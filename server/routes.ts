import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { insertTaskSchema } from "@shared/schema";
import { executeTask, stopTask, isTaskRunning, setTaskRepetitions } from "./automator";
import path from "path";
import fs from "fs";

const NRJ_CANDIDATES: Record<string, { name: string; targetUrl: string; actions: any[] }> = {
  youssef: {
    name: "يوسف حشيش",
    targetUrl: "https://www.radionrjfm.com/vote/42",
    actions: [
      { type: "check" as const, selector: '<input class="42" value="1" name="answers[738]" type="checkbox">', description: "اختيار يوسف حشيش" },
      { type: "click" as const, selector: '<button id="btnSub" type="submit">تصويت</button>', description: "ضغط زرار التصويت" },
    ],
  },
};

let nrjTaskIds: Record<string, string | null> = { youssef: null };

interface WatchdogConfig {
  candidate: string;
  targetVotes: number;
  delayMs: number;
  enabled: boolean;
  totalCompleted: number;
}
let watchdog: WatchdogConfig | null = null;

async function watchdogTick() {
  if (!watchdog || !watchdog.enabled) return;
  const { candidate, targetVotes, delayMs } = watchdog;
  const config = NRJ_CANDIDATES[candidate];
  if (!config) return;
  const taskId = nrjTaskIds[candidate];
  let completed = watchdog.totalCompleted;
  if (taskId) {
    try {
      const task = await storage.getTask(taskId);
      if (task) { completed = task.completedRuns || 0; watchdog.totalCompleted = completed; }
    } catch {}
  }
  if (completed >= targetVotes) {
    console.log(`[Watchdog] Target ${targetVotes} votes reached. Stopping.`);
    watchdog.enabled = false;
    return;
  }
  const running = taskId ? isTaskRunning(taskId) : false;
  const remaining = targetVotes - completed;
  if (!running) {
    console.log(`[Watchdog] Restarting for ${remaining} more votes...`);
    try {
      const task = await storage.createTask({
        name: `NRJ Vote - ${config.name} - auto-restart`,
        targetUrl: config.targetUrl,
        repetitions: remaining,
        delayMs,
        proxyUrl: null,
        actions: config.actions,
      });
      nrjTaskIds[candidate] = task.id;
      executeTask(task);
    } catch (e: any) {
      console.log(`[Watchdog] Restart failed: ${e.message}`);
    }
  }
}

export async function registerRoutes(httpServer: Server, app: Express): Promise<Server> {
  app.get("/api/nrj/status/:candidate", async (req, res) => {
    const candidate = req.params.candidate;
    const taskId = nrjTaskIds[candidate] || null;
    if (!taskId) return res.json({ running: false, completed: 0, failed: 0, total: 0, taskId: null });
    try {
      const task = await storage.getTask(taskId);
      if (!task) return res.json({ running: false, completed: 0, failed: 0, total: 0, taskId: null });
      res.json({ running: isTaskRunning(taskId), completed: task.completedRuns || 0, failed: task.failedRuns || 0, total: task.repetitions || 0, taskId });
    } catch (error: any) { res.status(500).json({ error: error.message }); }
  });

  app.post("/api/nrj/start/:candidate", async (req, res) => {
    const candidate = req.params.candidate;
    const config = NRJ_CANDIDATES[candidate];
    if (!config) return res.status(404).json({ error: "Candidate not found" });
    const { votes = 100, delayMs = 4000 } = req.body;
    try {
      const task = await storage.createTask({
        name: `NRJ Vote - ${config.name}`,
        targetUrl: config.targetUrl,
        repetitions: votes,
        delayMs,
        proxyUrl: null,
        actions: config.actions,
      });
      nrjTaskIds[candidate] = task.id;
      watchdog = { candidate, targetVotes: votes, delayMs, enabled: true, totalCompleted: 0 };
      console.log(`[Watchdog] Enabled for ${candidate} - target: ${votes} votes`);
      executeTask(task);
      res.json({ success: true, taskId: task.id });
    } catch (error: any) { res.status(500).json({ error: error.message }); }
  });

  app.post("/api/nrj/stop/:candidate", async (req, res) => {
    const candidate = req.params.candidate;
    const taskId = nrjTaskIds[candidate];
    if (watchdog && watchdog.candidate === candidate) { watchdog.enabled = false; watchdog = null; }
    if (!taskId) return res.json({ success: true });
    stopTask(taskId);
    nrjTaskIds[candidate] = null;
    res.json({ success: true });
  });

  setInterval(watchdogTick, 5 * 60 * 1000);
  console.log("[Watchdog] Monitoring started (checks every 5 minutes)");
  return httpServer;
}
