import { appStore } from "../store/useAppStore";
import {
  getAction,
  type ActionStore,
} from "./registry";

export interface VerifiableStep {
  action: string;
  params: Record<string, unknown>;
}

export function verifyStep(
  step: VerifiableStep,
  store: ActionStore = appStore
): boolean {
  const action = getAction(step.action);
  if (!action) {
    throw new Error(`Cannot verify unknown action '${step.action}'.`);
  }

  return action.verify(store.getState(), step.params);
}
