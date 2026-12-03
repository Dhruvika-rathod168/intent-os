// Single Action Registry: all permitted frontend/backend actions live here.
export interface ActionDefinition {
  id: string;
  description: string;
}

export const actionRegistry: Record<string, ActionDefinition> = {};
