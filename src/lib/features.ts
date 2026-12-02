/** Team membership is enabled; advanced workspace features remain deferred. */
export const features = {
  integrations: false,
  customDomains: false,
  teams: true,
  feedbackAi: false,
  lens: process.env.NEXT_PUBLIC_LENS_ENABLED === 'true',
  pulse: process.env.NEXT_PUBLIC_PULSE_ENABLED === 'true',
} as const;
export type Feature = keyof typeof features;
