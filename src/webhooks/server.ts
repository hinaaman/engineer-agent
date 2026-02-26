import express, { Request, Response } from "express";
import crypto from "crypto";
import { runAgent } from "../agent/graph.js";

const app = express();

app.post(
  "/webhooks/linear",
  express.raw({ type: "*/*" }),
  (req: Request, res: Response) => {
    console.log("Received Linear webhook");

    // Verify signature
    const secret = process.env.LINEAR_WEBHOOK_SECRET;
    if (secret) {
      const signature = req.headers["linear-signature"] as string | undefined;
      if (!signature) {
        res.status(401).json({ error: "Missing Linear-Signature header" });
        return;
      }
      const expected = crypto
        .createHmac("sha256", secret)
        .update(req.body as Buffer)
        .digest("hex");
      try {
        const sigBuf = Buffer.from(signature);
        const expBuf = Buffer.from(expected);
        if (
          sigBuf.length !== expBuf.length ||
          !crypto.timingSafeEqual(sigBuf, expBuf)
        ) {
          res.status(401).json({ error: "Invalid signature" });
          return;
        }
      } catch {
        res.status(401).json({ error: "Invalid signature" });
        return;
      }
    }

    // Parse body
    const payload = JSON.parse((req.body as Buffer).toString()) as {
      type?: string;
      action?: string;
      data?: { id?: string; assigneeId?: string };
    };

    const agentUserId = process.env.LINEAR_AGENT_USER_ID;

    if (
      payload.type === "Issue" &&
      payload.action === "update" &&
      payload.data?.assigneeId === agentUserId
    ) {
      const issueId = payload.data!.id!;
      console.log(`Triggering agent for issue ${issueId}`);
      runAgent(issueId).catch((err) =>
        console.error(`Agent failed for ${issueId}:`, err)
      );
    }

    res.status(200).json({ ok: true });
  }
);

export { app };
