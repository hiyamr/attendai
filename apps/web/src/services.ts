import { createAuth } from "@attendai/auth";
import { createDb } from "@attendai/db";

import { ENV } from "./env.server";

export const db = createDb(ENV);
export const auth = createAuth(ENV, db);
