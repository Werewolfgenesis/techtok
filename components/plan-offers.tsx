"use client";

import { useEffect, useState } from "react";
import { api, euro, type Entitlement } from "./interview-types";

export function PlanOffers({
  entitlement,
  sessionId,
  onChanged,
}: {
  entitlement: Entitlement;
  sessionId?: string;
  onChanged: () => void;
}) {
  const [message, setMessage] = useState<string | null>(null);
  const [due, setDue] = useState<number | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    void api("/api/interview/events", { body: { kind: "offer_seen", sessionId: sessionId ?? null } }).catch(() => {});
  }, [sessionId]);

  async function checkout(plan: "mid" | "senior") {
    setPending(true);
    setMessage(null);
    try {
      const result = await api<{ kind: string; url?: string }>("/api/billing/checkout", { body: { plan } });
      if (result.url) window.location.href = result.url;
      else setMessage("Плащането вече е започнато. Изчакай потвърждението или отвори управлението.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Плащането не тръгна.");
    } finally {
      setPending(false);
    }
  }

  async function previewUpgrade() {
    setPending(true);
    setMessage(null);
    try {
      const result = await api<{ dueEur?: number; error?: string }>("/api/billing/change-plan", {
        body: { plan: "senior", confirm: false },
      });
      setDue(result.dueEur ?? 0);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Не успях да сметна доплащането.");
    } finally {
      setPending(false);
    }
  }

  async function confirmUpgrade() {
    setPending(true);
    try {
      const result = await api<{ pending: boolean }>("/api/billing/change-plan", { body: { plan: "senior", confirm: true } });
      setDue(null);
      setMessage(result.pending
        ? "Доплащането не мина. Mid остава до края на периода."
        : "Senior е активен за остатъка от периода.");
      onChanged();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Ъпгрейдът не мина.");
    } finally {
      setPending(false);
    }
  }

  async function downgrade() {
    setPending(true);
    try {
      await api("/api/billing/change-plan", { body: { plan: "mid", confirm: true } });
      setMessage("Senior остава до края на периода. После започва Mid с 4 интервюта.");
      onChanged();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Смяната не мина.");
    } finally {
      setPending(false);
    }
  }

  async function portal() {
    setPending(true);
    try {
      const result = await api<{ url: string }>("/api/billing/portal", { method: "POST" });
      window.location.href = result.url;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Порталът не се отвори.");
      setPending(false);
    }
  }

  const mid = entitlement.plan === "mid";
  const senior = entitlement.plan === "senior";

  return (
    <section className="plan-offers">
      <h2>Следващо интервю</h2>
      <p>Mid и Senior ползват същия режим. Разликата е броят и дължината.</p>
      <div className="plan-grid">
        <article className={mid ? "plan-card current" : "plan-card"}>
          <h3>Mid</h3>
          <p className="plan-price">{euro(entitlement.prices.mid)} <span>/ месец</span></p>
          <p>4 интервюта на платен период, до 20 минути.</p>
          {senior ? (
            <button className="restart ghost" type="button" disabled={pending} onClick={() => void downgrade()}>
              Към Mid от следващия период
            </button>
          ) : mid ? <p className="plan-current">Текущ план</p> : (
            <button className="restart" type="button" disabled={pending} onClick={() => void checkout("mid")}>Избери Mid</button>
          )}
        </article>
        <article className={senior ? "plan-card current" : "plan-card"}>
          <h3>Senior</h3>
          <p className="plan-price">{euro(entitlement.prices.senior)} <span>/ месец</span></p>
          <p>8 интервюта на платен период, до 45 минути.</p>
          {senior ? <p className="plan-current">Текущ план</p> : mid ? (
            due === null ? (
              <button className="restart" type="button" disabled={pending} onClick={() => void previewUpgrade()}>Виж доплащането</button>
            ) : (
              <button className="restart" type="button" disabled={pending} onClick={() => void confirmUpgrade()}>
                Доплати {euro(due)} и мина на Senior
              </button>
            )
          ) : (
            <button className="restart" type="button" disabled={pending} onClick={() => void checkout("senior")}>Избери Senior</button>
          )}
        </article>
      </div>
      {entitlement.subscription && (
        <button className="restart ghost" type="button" disabled={pending} onClick={() => void portal()}>
          Управление на абонамента
        </button>
      )}
      {entitlement.subscription?.cancelAtPeriodEnd && <p>Отказът е за края на периода. Дотогава планът и историята остават.</p>}
      {entitlement.subscription?.scheduledPlan && (
        <p>От следващия период планът става {entitlement.subscription.scheduledPlan === "mid" ? "Mid" : "Senior"}.</p>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
