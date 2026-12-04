import { Router } from "express";
import {
  createPushToken,
  deletePushToken,
  deleteSession,
  getSessions,
} from "../controllers/session.controller";
import { requireAuth } from "../middleware/auth.middleware";
import { validate } from "../middleware/validate.middleware";
import {
  deletePushTokenSchema,
  pushTokenSchema,
} from "../validations/message.validation";
import { userIdParamSchema } from "../validations/user.validation";

export const sessionRouter = Router();
sessionRouter.use(requireAuth);
sessionRouter.get("/", getSessions);
sessionRouter.delete("/:id", validate(userIdParamSchema), deleteSession);

export const pushTokenRouter = Router();
pushTokenRouter.use(requireAuth);
pushTokenRouter.post("/", validate(pushTokenSchema), createPushToken);
pushTokenRouter.delete("/", validate(deletePushTokenSchema), deletePushToken);
