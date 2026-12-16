import { z } from 'zod';

/**
 * SQLite has no enum type, so these unions are the contract. Every write path
 * parses through the matching Zod schema; nothing assigns a status by string
 * literal at the call site.
 */

export const ORDER_STATUS = ['PLACED', 'COMPLETED', 'CANCELLED'] as const;
export const orderStatusSchema = z.enum(ORDER_STATUS);
export type OrderStatus = z.infer<typeof orderStatusSchema>;

export const REWARD_STATUS = ['ACTIVE', 'REDEEMED', 'EXPIRED', 'VOID'] as const;
export const rewardStatusSchema = z.enum(REWARD_STATUS);
export type RewardStatus = z.infer<typeof rewardStatusSchema>;

export const CONSENT_CHANNEL = ['MARKETING'] as const;
export const consentChannelSchema = z.enum(CONSENT_CHANNEL);

export const CONSENT_SOURCE = ['ENROLMENT', 'GUEST_WALLET', 'UNSUBSCRIBE_LINK', 'STAFF'] as const;
export const consentSourceSchema = z.enum(CONSENT_SOURCE);
export type ConsentSource = z.infer<typeof consentSourceSchema>;

export const ALLERGEN_STATUS = ['VERIFIED', 'UNKNOWN'] as const;
export const allergenStatusSchema = z.enum(ALLERGEN_STATUS);

export const CASE_STATUS = ['OPEN', 'RESOLVED'] as const;
export const caseStatusSchema = z.enum(CASE_STATUS);

export const AGENT_ACTION_TYPE = ['REMIND_REWARD', 'RECOVERY_REVIEW'] as const;
export const agentActionTypeSchema = z.enum(AGENT_ACTION_TYPE);
export type AgentActionType = z.infer<typeof agentActionTypeSchema>;

/** What the model may choose. SKIP is a decision, not an action to dispatch. */
export const DECISION_ACTION = [...AGENT_ACTION_TYPE, 'SKIP'] as const;
export const decisionActionSchema = z.enum(DECISION_ACTION);
export type DecisionAction = z.infer<typeof decisionActionSchema>;

/**
 * Outbox lifecycle. SIMULATED is terminal and must never be counted as
 * provider acceptance; ACCEPTED means the provider accepted the request, which
 * is still not delivery.
 */
export const ACTION_STATUS = [
  'PENDING_APPROVAL',
  'READY',
  'SENDING',
  'ACCEPTED',
  'FAILED',
  'UNKNOWN',
  'BLOCKED',
  'SIMULATED',
  'REJECTED',
] as const;
export const actionStatusSchema = z.enum(ACTION_STATUS);
export type ActionStatus = z.infer<typeof actionStatusSchema>;

export const REASON_CODE = [
  'REWARD_EXPIRING',
  'SATISFIED_GUEST',
  'LOW_RATING',
  'NO_ELIGIBLE_ACTION',
  'CONTACT_CAP',
  'NO_CONSENT',
  'ACTIVE_CASE',
  'RECENT_VISIT',
  'NO_COMPLETED_VISIT',
  'REWARD_NOT_ACTIVE',
  'REWARD_NOT_EXPIRING',
  'COOLDOWN',
  'BUDGET_EXHAUSTED',
  'DUPLICATE_ACTION',
  'NO_VERIFIED_RECIPIENT',
] as const;
export const reasonCodeSchema = z.enum(REASON_CODE);
export type ReasonCode = z.infer<typeof reasonCodeSchema>;

export const RUN_TRIGGER = ['SCHEDULED', 'MANUAL'] as const;
export const runTriggerSchema = z.enum(RUN_TRIGGER);
export type RunTrigger = z.infer<typeof runTriggerSchema>;

export const RUN_MODE = ['FIXTURE', 'LIVE'] as const;
export const runModeSchema = z.enum(RUN_MODE);
export type RunMode = z.infer<typeof runModeSchema>;

export const OFFER_KEY_WELCOME = 'WELCOME';
export const REWARD_TYPE_FREE_ITEM = 'FREE_ITEM';
