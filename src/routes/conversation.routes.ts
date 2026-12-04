import { Router } from "express";
import {
  archiveConversation,
  createDirectConversation,
  getConversationById,
  getConversations,
} from "../controllers/conversation.controller";
import {
  getMessages,
  markConversationAsRead,
  postMessage,
} from "../controllers/message.controller";
import { requireAuth } from "../middleware/auth.middleware";
import { validate } from "../middleware/validate.middleware";
import {
  archiveConversationSchema,
  conversationIdParamSchema,
  createDirectConversationSchema,
  listConversationsSchema,
} from "../validations/conversation.validation";
import {
  listMessagesSchema,
  sendMessageSchema,
} from "../validations/message.validation";

const router = Router();

router.use(requireAuth);

router.post("/direct", validate(createDirectConversationSchema), createDirectConversation);
router.get("/", validate(listConversationsSchema), getConversations);
router.get("/:id", validate(conversationIdParamSchema), getConversationById);
router.get("/:id/messages", validate(listMessagesSchema), getMessages);
router.post("/:id/messages", validate(sendMessageSchema), postMessage);
router.post("/:id/read", validate(conversationIdParamSchema), markConversationAsRead);
router.patch("/:id/archive", validate(archiveConversationSchema), archiveConversation);

export default router;
