import { Router } from "express";
import {
  deleteMessage,
  markMessageAsRead,
  patchMessage,
} from "../controllers/message.controller";
import { requireAuth } from "../middleware/auth.middleware";
import { validate } from "../middleware/validate.middleware";
import {
  editMessageSchema,
  messageIdParamSchema,
} from "../validations/message.validation";

const router = Router();

router.use(requireAuth);

router.patch("/:id", validate(editMessageSchema), patchMessage);
router.delete("/:id", validate(messageIdParamSchema), deleteMessage);
router.post("/:id/read", validate(messageIdParamSchema), markMessageAsRead);

export default router;
