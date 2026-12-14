# TechTok — next

Discussion backlog for after the current skeleton and personalization. Item 1 is decided. Talk through the rest before building it.

The hidden skill index already exists. It moves on the first answer before the explanation is revealed, stays per topic, and feeds which cards the tape suggests. Skipping and opening the explanation do not move it. Starting values, scale, and step size are still uncalibrated. See the skill-index section in [techtok_docs.md](techtok_docs.md).

## 1. Show Elo — decided

The profile shows named levels only: Начинаещ, Junior, Mid, and Senior. The Elo number stays hidden. There is one overall level and one level per topic. A topic stays in calibrating until it has 3 answers, and the overall level does too until at least one topic is calibrated. The same index still drives which cards the tape suggests. Nothing about skill is shown on the card.

The profile also shows all-time stats: accuracy, a day streak in Europe/Sofia time (still alive if the last answer was yesterday, plus the best streak), answer count and accuracy on each topic row, and correct answers out of answered for light, moderate, and challenging.

Still open: the starting value, scale, and step size are uncalibrated, and card difficulty is not yet adjusted from real answers.

## 2. Make it profitable — decided

The paid product is Interview Mode, not the tape. Junior is one free interview per account. Mid is €9.90 for 4 interviews a month, up to 20 minutes. Senior is €24.90 for 8 interviews, up to 45 minutes. Stripe Checkout, Customer Portal and webhooks are the billing path. Prices stay configurable. See [techtok-monetization-interview-mode.md](techtok-monetization-interview-mode.md).

## 3. Interview simulator — decided

Interview Mode is a separate signed-in flow. The person picks a role, a target level and a duration, then answers one case in text or voice. The score stays off the feed skill index. History remains readable after a subscription ends. Same document as item 2.
