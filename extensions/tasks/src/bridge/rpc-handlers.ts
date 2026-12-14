import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerRpcHandler } from "../../../lib/rpc.js";
import type { TransitionTarget } from "../fsm.js";
import { updateTaskFromRpc } from "../lifecycle/fsm-dispatch.js";
import type { TaskRuntime } from "../lifecycle/store-glue.js";

export type UpdateTaskRpcParams = {
  requestId: string;
  taskId: string;
  status?: TransitionTarget;
  subject?: string;
  description?: string;
  activeForm?: string;
  owner?: string;
  metadata?: Record<string, any>;
  addBlocks?: string[];
  addBlockedBy?: string[];
};

export function registerTaskRpcHandlers(pi: ExtensionAPI, runtime: TaskRuntime) {
  registerRpcHandler(pi as any, "tasks", "update", (raw) => {
    const { requestId: _requestId, taskId, ...fields } = raw as UpdateTaskRpcParams;
    return updateTaskFromRpc(runtime, taskId, fields);
  });
}
