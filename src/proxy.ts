import { refuseIngress } from "./server/fatoora/admission";

// No matcher exclusions: the deployment policy also covers static assets.
export function proxy(request: Request) {
  return refuseIngress(request);
}
