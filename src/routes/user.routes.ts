import { Router } from "express";
import {
  block,
  getBlocked,
  getById,
  getMe,
  search,
  unblock,
  updateMe,
} from "../controllers/user.controller";
import { requireAuth } from "../middleware/auth.middleware";
import { validate } from "../middleware/validate.middleware";
import {
  searchUsersSchema,
  updateProfileSchema,
  userIdParamSchema,
} from "../validations/user.validation";

const router = Router();

router.use(requireAuth);

router.get("/me", getMe);
router.patch("/me", validate(updateProfileSchema), updateMe);
router.get("/search", validate(searchUsersSchema), search);
router.get("/blocked", getBlocked);
router.get("/:id", validate(userIdParamSchema), getById);
router.post("/:id/block", validate(userIdParamSchema), block);
router.delete("/:id/block", validate(userIdParamSchema), unblock);

export default router;
