import {
  randomBytes,
  createHash,
  scrypt as scryptCb,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import type { Express, RequestHandler } from "express";
import type { Db } from "mongodb";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
const scrypt = promisify(scryptCb);
export async function passwordHash(
  password: string,
  salt = randomBytes(16).toString("hex"),
) {
  const key = (await scrypt(password, salt, 64)) as Buffer;
  return `${salt}:${key.toString("hex")}`;
}
async function passwordMatches(password: string, encoded: string) {
  const [salt, expected] = encoded.split(":");
  if (!salt || !expected) return false;
  const actual = (await passwordHash(password, salt)).split(":")[1];
  const a = Buffer.from(actual, "hex"),
    b = Buffer.from(expected, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}
export function installAdminAuth(app: Express, db: Db): RequestHandler {
  const admins = db.collection<any>("administrators"),
    tokens = db.collection<any>("adminSessions");
  const hash = (v: string) => createHash("sha256").update(v).digest("hex");
  const required: RequestHandler = async (req: any, res, next) => {
    const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (!token)
      return res.status(401).json({ error: "Administrator sign-in required." });
    const session = await tokens.findOne({
      tokenHash: hash(token),
      expiresAt: { $gt: new Date() },
    });
    const account = session
      ? await admins.findOne({ _id: session.adminId, disabled: { $ne: true } })
      : null;
    if (!account)
      return res
        .status(401)
        .json({ error: "Administrator session expired. Sign in again." });
    req.staff = account;
    req.player = account;
    req.session = session;
    next();
  };
  app.post(
    "/admin/auth/login",
    rateLimit({
      message: { error: "Too many requests. Please try again shortly." },
      windowMs: 15 * 60000,
      limit: 5,
    }),
    async (req, res) => {
      const input = z
        .object({
          username: z.string().trim().toLowerCase().min(3).max(120),
          password: z.string().min(1).max(256),
        })
        .strict()
        .parse(req.body);
      const admin = await admins.findOne({
        username: input.username,
        disabled: { $ne: true },
      });
      // Always run the password derivation, including for unknown accounts.
      const valid = await passwordMatches(
        input.password,
        admin?.passwordHash ||
          "00000000000000000000000000000000:" + "00".repeat(64),
      );
      if (!admin || !valid)
        return res
          .status(401)
          .json({ error: "Invalid administrator credentials." });
      const token = randomBytes(32).toString("base64url"),
        now = new Date();
      await tokens.insertOne({
        adminId: admin._id,
        tokenHash: hash(token),
        issuedAt: now,
        expiresAt: new Date(Date.now() + 15 * 60000),
      });
      res.json({
        token,
        admin: {
          name: admin.name,
          role: admin.role,
          mustChangePassword: !!admin.mustChangePassword,
        },
      });
    },
  );
  /**
   * The first owner signs up from the console with a password of their own. ADMIN_SETUP_KEY is a
   * phrase the owner pastes into the host's settings; without it, or once an owner exists,
   * there is nothing to set up.
   */
  const setupKey = () => process.env.ADMIN_SETUP_KEY?.trim() || "";
  const ownerExists = async () =>
    !!(await admins.findOne({ role: "owner" }, { projection: { _id: 1 } }));
  app.get("/admin/auth/setup", async (_req, res) =>
    res.json({ needed: !(await ownerExists()) }),
  );
  app.post(
    "/admin/auth/setup",
    rateLimit({
      message: { error: "Too many requests. Please try again shortly." },
      windowMs: 15 * 60000,
      limit: 5,
    }),
    async (req, res) => {
      const input = z
        .object({
          setupKey: z.string().max(256),
          username: z
            .string()
            .trim()
            .toLowerCase()
            .regex(/^[a-z0-9@._-]{3,120}$/),
          name: z.string().trim().min(2).max(80),
          password: z.string().min(16).max(256),
        })
        .strict()
        .parse(req.body);
      const key = setupKey();
      if (key.length < 20)
        return res.status(403).json({
          error:
            "Setup is switched off. Add ADMIN_SETUP_KEY (at least 20 characters) to the server's environment first.",
        });
      // Equal-length digests, so the comparison takes the same time however much matches.
      const typed = Buffer.from(hash(input.setupKey.trim()));
      if (!timingSafeEqual(typed, Buffer.from(hash(key))))
        return res.status(403).json({ error: "That setup key is not right." });
      if (await ownerExists())
        return res
          .status(409)
          .json({ error: "The owner account already exists. Sign in." });
      // A fixed id: a second submission, however close, is a duplicate key, never a second owner.
      await admins.insertOne({
        _id: "owner",
        username: input.username,
        name: input.name,
        email: null,
        emailVerified: false,
        role: "owner",
        passwordHash: await passwordHash(input.password),
        mustChangePassword: false,
        createdAt: new Date(),
      });
      res.status(201).json({ created: true });
    },
  );
  app.post("/admin/auth/password", required, async (req: any, res) => {
    const input = z
      .object({
        currentPassword: z.string().max(256),
        newPassword: z.string().min(16).max(256),
      })
      .strict()
      .parse(req.body);
    if (!(await passwordMatches(input.currentPassword, req.staff.passwordHash)))
      return res.status(401).json({ error: "Current password is incorrect." });
    if (input.currentPassword === input.newPassword)
      return res.status(400).json({ error: "Choose a different password." });
    const changed = await admins.updateOne(
      { _id: req.staff._id, passwordHash: req.staff.passwordHash },
      {
        $set: {
          passwordHash: await passwordHash(input.newPassword),
          mustChangePassword: false,
          passwordChangedAt: new Date(),
        },
      },
    );
    if (!changed.modifiedCount)
      return res
        .status(409)
        .json({ error: "Credentials changed. Sign in again." });
    await tokens.deleteMany({ adminId: req.staff._id });
    res.status(204).end();
  });
  app.post("/admin/auth/logout", required, async (req: any, res) => {
    await tokens.deleteOne({ _id: req.session._id });
    res.status(204).end();
  });
  return required;
}
