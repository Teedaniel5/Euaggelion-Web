export type Plan = {
  tier: "FREE_TRIAL" | "BASIC" | "PROFESSIONAL" | "PREMIUM_AI";
  name: string;
  priceMonthly: number | null;
  maxActivations: number;
  analysisMode: boolean;
  semiAuto: boolean;
  fullAuto: boolean;
  backtesting: boolean;
  features: string[];
};

export const PLANS: Plan[] = [
  {
    tier: "FREE_TRIAL",
    name: "Free Trial",
    priceMonthly: 0,
    maxActivations: 1,
    analysisMode: true,
    semiAuto: false,
    fullAuto: false,
    backtesting: true,
    features: [
      "1 active strategy",
      "Analysis mode only",
      "Market data and strategy insights",
      "Deriv MT5 account monitoring",
      "Backtesting centre",
    ],
  },
  {
    tier: "BASIC",
    name: "Basic",
    priceMonthly: 29,
    maxActivations: 2,
    analysisMode: true,
    semiAuto: true,
    fullAuto: false,
    backtesting: true,
    features: [
      "2 active strategies",
      "Semi-automatic trade approvals",
      "Backtesting centre",
      "Full risk control centre",
    ],
  },
  {
    tier: "PROFESSIONAL",
    name: "Professional",
    priceMonthly: 79,
    maxActivations: 5,
    analysisMode: true,
    semiAuto: true,
    fullAuto: true,
    backtesting: true,
    features: [
      "5 active strategies",
      "Fully automatic mode within risk limits",
      "Priority AI assistant context",
      "Advanced performance analytics",
    ],
  },
  {
    tier: "PREMIUM_AI",
    name: "Premium AI",
    priceMonthly: 149,
    maxActivations: 10,
    analysisMode: true,
    semiAuto: true,
    fullAuto: true,
    backtesting: true,
    features: [
      "10 active strategies",
      "Full automation with dedicated AI context",
      "Custom AI confluence strategy tuning",
      "Priority support",
    ],
  },
];

export const PLAN_MAP = new Map(PLANS.map((p) => [p.tier, p]));

export function planFor(tier: string | null | undefined): Plan {
  return PLAN_MAP.get((tier as Plan["tier"]) ?? "FREE_TRIAL") ?? PLANS[0];
}
