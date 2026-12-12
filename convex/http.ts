import { httpRouter } from "convex/server";
import { auth } from "./auth";

/** HTTP-маршруты деплоймента: сейчас только колбэки Convex Auth (OAuth). */
const router = httpRouter();
auth.addHttpRoutes(router);

export default router;
