import { type AttemptStatus, canTransitionAttempt, sourcesOf } from "../../core/status.js";

/** A live attempt can still be cancelled; an ended one (failed, cancelled, expired) has no way on but `paid`. */
const isEnded = (status: AttemptStatus) => !canTransitionAttempt(status, "cancelled");

/** Statuses a provider result can still change: `redirected` and `verifying`. */
export const VERIFIABLE: readonly AttemptStatus[] = sourcesOf("verifying");
/** Ended gateway statuses a provider success can still settle: `failed`, `cancelled`, `expired`. */
export const ENDED: readonly AttemptStatus[] = sourcesOf("paid").filter(isEnded);
/** Statuses a confirmed payment settles from while the attempt is live: gateway and card-to-card review. */
export const LIVE: readonly AttemptStatus[] = sourcesOf("paid").filter((status) => !isEnded(status));
/**
 * Attempts that `failAttempt` ends: those that never reached the provider. From `redirected` on the customer may have
 * paid, so only what the provider answered ends the attempt, through `recordVerification`.
 */
export const FAILABLE: readonly AttemptStatus[] = ["created"];
