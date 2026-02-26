import "dotenv/config";
import { app } from "./webhooks/server.js";

const port = process.env.PORT ? parseInt(process.env.PORT, 10) : 8000;

app.listen(port, () => {
  console.log(`Engineer Agent running on port ${port}`);
  console.log("Waiting for Linear webhook assignments...");
});
