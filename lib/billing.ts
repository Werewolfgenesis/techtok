import "server-only";
import Stripe from "stripe";
import { database } from "./db";
import {
  accountIdForCustomer,
  applyPaidInvoice,
  checkoutBlock,
  claimStripeEvent,
  loadBilling,
  markStripeEvent,
  rememberCheckout,
  setScheduledPlan,
  syncSubscription,
  withBillingTransaction,
  type PaidPlan,
  type SubscriptionSnapshot,
} from "./billing-sync";
import { isUuid } from "./api";
import { planForPrice, priceForPlan } from "./plans";

let portalConfiguration: string | null = null;

export function stripeClient() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("STRIPE_SECRET_KEY is unset.");
  return new Stripe(key);
}

export function appUrl() {
  return (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
}

export async function startCheckout(accountId: string, plan: PaidPlan, email: string | null) {
  const block = await checkoutBlock(accountId);
  if (block === "portal") {
    const url = await startPortal(accountId);
    return { kind: "portal" as const, url };
  }
  if (block === "pending") return { kind: "pending" as const };
  const price = priceForPlan(plan);
  if (!price) throw new Error("Липсва Stripe Price ID за плана.");
  const stripe = stripeClient();
  const customerId = await ensureCustomer(stripe, accountId, email);
  await rememberCheckout(accountId, plan);
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    client_reference_id: accountId,
    line_items: [{ price, quantity: 1 }],
    success_url: `${appUrl()}/interview?checkout=success`,
    cancel_url: `${appUrl()}/interview?checkout=cancel`,
    metadata: { account_id: accountId },
    subscription_data: { metadata: { account_id: accountId } },
  });
  if (!session.url) throw new Error("Stripe не върна адрес за плащане.");
  return { kind: "checkout" as const, url: session.url };
}

export async function startPortal(accountId: string) {
  const billing = await loadBilling(accountId);
  if (!billing?.customerId) return null;
  const stripe = stripeClient();
  const configuration = await ensurePortal(stripe);
  const session = await stripe.billingPortal.sessions.create({
    customer: billing.customerId,
    return_url: `${appUrl()}/interview`,
    configuration,
  });
  return session.url;
}

export async function changePlan(accountId: string, plan: PaidPlan, confirm: boolean) {
  const billing = await loadBilling(accountId);
  if (!billing?.subscriptionId || !billing.customerId || (billing.plan !== "mid" && billing.plan !== "senior")) {
    return { error: "Няма активен абонамент за смяна." as const };
  }
  if (billing.plan === plan) return { error: "Този план вече е активен." as const };
  const stripe = stripeClient();
  const subscription = await stripe.subscriptions.retrieve(billing.subscriptionId);
  const item = subscription.items.data[0];
  if (!item) return { error: "Абонаментът няма цена." as const };
  const price = priceForPlan(plan);
  if (!price) return { error: "Липсва Stripe Price ID за плана." as const };

  if (plan === "senior") {
    const preview = await stripe.invoices.createPreview({
      customer: billing.customerId,
      subscription: billing.subscriptionId,
      subscription_details: {
        items: [{ id: item.id, price }],
        proration_behavior: "always_invoice",
      },
    });
    if (!confirm) {
      return { preview: true as const, dueEur: (preview.amount_due ?? 0) / 100, currency: preview.currency };
    }
    const updated = await stripe.subscriptions.update(billing.subscriptionId, {
      items: [{ id: item.id, price }],
      proration_behavior: "always_invoice",
      payment_behavior: "pending_if_incomplete",
      expand: ["latest_invoice"],
    });
    await syncStripeSubscription(updated, accountId);
    const pending = Boolean(updated.pending_update);
    if (!pending) await applyExpandedInvoice(updated);
    return { preview: false as const, pending };
  }

  const periodEnd = item.current_period_end;
  const scheduleId = typeof subscription.schedule === "string"
    ? subscription.schedule
    : subscription.schedule?.id ?? billing.scheduleId;
  const schedule = scheduleId
    ? await stripe.subscriptionSchedules.retrieve(scheduleId)
    : await stripe.subscriptionSchedules.create({ from_subscription: billing.subscriptionId });
  const current = schedule.phases[0];
  await stripe.subscriptionSchedules.update(schedule.id, {
    end_behavior: "release",
    phases: [
      {
        items: current.items.map((phaseItem) => ({
          price: typeof phaseItem.price === "string" ? phaseItem.price : phaseItem.price.id,
          quantity: phaseItem.quantity ?? 1,
        })),
        start_date: current.start_date,
        end_date: periodEnd,
        proration_behavior: "none",
      },
      {
        items: [{ price, quantity: 1 }],
        proration_behavior: "none",
      },
    ],
  });
  await setScheduledPlan(accountId, "mid", schedule.id);
  return { scheduled: true as const, plan: "mid" as const };
}

export async function receiveStripeEvent(rawBody: string, signature: string | null) {
  if (!signature) return false;
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) throw new Error("STRIPE_WEBHOOK_SECRET is unset.");
  const stripe = stripeClient();
  const event = stripe.webhooks.constructEvent(rawBody, signature, secret);
  const claim = await claimStripeEvent(database(), event.id, event.type);
  if (claim === "done") return true;
  await dispatchEvent(stripe, event);
  await markStripeEvent(database(), event.id);
  return true;
}

async function dispatchEvent(stripe: Stripe, event: Stripe.Event) {
  if (event.type === "checkout.session.completed") {
    await onCheckout(stripe, event.data.object);
    return;
  }
  if (event.type === "invoice.paid") {
    await onInvoicePaid(stripe, event.data.object);
    return;
  }
  if (event.type === "invoice.payment_failed") {
    const subscriptionId = invoiceSubscriptionId(event.data.object);
    if (subscriptionId) await syncById(stripe, subscriptionId, null);
    return;
  }
  if (event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted") {
    await syncStripeSubscription(event.data.object, null);
  }
}

async function onCheckout(stripe: Stripe, session: Stripe.Checkout.Session) {
  const accountId = isUuid(session.client_reference_id)
    ? session.client_reference_id
    : isUuid(session.metadata?.account_id)
      ? session.metadata.account_id
      : null;
  const subscriptionId = typeof session.subscription === "string" ? session.subscription : session.subscription?.id;
  if (!subscriptionId) return;
  await syncById(stripe, subscriptionId, accountId);
  const subscription = await stripe.subscriptions.retrieve(subscriptionId, { expand: ["latest_invoice"] });
  await applyExpandedInvoice(subscription);
}

async function onInvoicePaid(stripe: Stripe, invoice: Stripe.Invoice) {
  const subscriptionId = invoiceSubscriptionId(invoice);
  if (!subscriptionId) return;
  const subscription = await stripe.subscriptions.retrieve(subscriptionId);
  const accountId = await accountFromSubscription(subscription);
  if (!accountId) return;
  await syncStripeSubscription(subscription, accountId);
  if (subscription.pending_update && invoice.billing_reason === "subscription_update") return;
  await applyInvoice(invoice, subscription, accountId);
}

async function applyExpandedInvoice(subscription: Stripe.Subscription) {
  const invoice = subscription.latest_invoice;
  if (!invoice || typeof invoice === "string" || invoice.status !== "paid") return;
  const accountId = await accountFromSubscription(subscription);
  if (!accountId) return;
  if (subscription.pending_update && invoice.billing_reason === "subscription_update") return;
  await applyInvoice(invoice, subscription, accountId);
}

async function applyInvoice(invoice: Stripe.Invoice, subscription: Stripe.Subscription, accountId: string) {
  const item = subscription.items.data[0];
  const plan = planForPrice(item?.price?.id);
  if (!plan || !item) return;
  await withBillingTransaction((client) => applyPaidInvoice(client, {
    invoiceId: invoice.id,
    accountId,
    subscriptionId: subscription.id,
    plan,
    reason: invoice.billing_reason,
    periodStart: new Date(item.current_period_start * 1000),
    periodEnd: new Date(item.current_period_end * 1000),
  }));
}

async function syncById(stripe: Stripe, subscriptionId: string, hintedAccount: string | null) {
  const subscription = await stripe.subscriptions.retrieve(subscriptionId);
  await syncStripeSubscription(subscription, hintedAccount);
}

async function syncStripeSubscription(subscription: Stripe.Subscription, hintedAccount: string | null) {
  const accountId = hintedAccount ?? await accountFromSubscription(subscription);
  if (!accountId) return;
  const customerId = typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id;
  const item = subscription.items.data[0];
  const snap: SubscriptionSnapshot = {
    customerId,
    subscriptionId: subscription.id,
    status: subscription.status,
    plan: planForPrice(item?.price?.id),
    periodStart: item ? new Date(item.current_period_start * 1000) : null,
    periodEnd: item ? new Date(item.current_period_end * 1000) : null,
    cancelAtPeriodEnd: subscription.cancel_at_period_end,
    pendingUpdate: subscription.pending_update,
    scheduleId: typeof subscription.schedule === "string" ? subscription.schedule : subscription.schedule?.id ?? null,
  };
  await syncSubscription(database(), accountId, snap);
}

async function accountFromSubscription(subscription: Stripe.Subscription) {
  if (isUuid(subscription.metadata?.account_id)) return subscription.metadata.account_id;
  const customerId = typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id;
  return accountIdForCustomer(database(), customerId);
}

function invoiceSubscriptionId(invoice: Stripe.Invoice) {
  const parent = invoice.parent?.subscription_details?.subscription;
  if (typeof parent === "string") return parent;
  if (parent && typeof parent === "object") return parent.id;
  return null;
}

async function ensureCustomer(stripe: Stripe, accountId: string, email: string | null) {
  const billing = await loadBilling(accountId);
  if (billing?.customerId) return billing.customerId;
  const customer = await stripe.customers.create({
    email: email ?? undefined,
    metadata: { account_id: accountId },
  });
  try {
    await database().query(`
      INSERT INTO billing_customers (account_id, stripe_customer_id) VALUES ($1, $2)
    `, [accountId, customer.id]);
  } catch {
    const again = await loadBilling(accountId);
    if (again?.customerId) return again.customerId;
    throw new Error("Не успях да запиша Stripe клиента.");
  }
  return customer.id;
}

async function ensurePortal(stripe: Stripe) {
  if (process.env.STRIPE_PORTAL_CONFIGURATION) return process.env.STRIPE_PORTAL_CONFIGURATION;
  if (portalConfiguration) return portalConfiguration;
  const created = await stripe.billingPortal.configurations.create({
    business_profile: { headline: "TechTok" },
    features: {
      invoice_history: { enabled: true },
      payment_method_update: { enabled: true },
      subscription_cancel: { enabled: true, mode: "at_period_end", proration_behavior: "none" },
      subscription_update: {
        enabled: false,
        default_allowed_updates: [],
        proration_behavior: "none",
      },
    },
  });
  portalConfiguration = created.id;
  return created.id;
}
