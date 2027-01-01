ALTER TABLE "rdp_sessions"
  ADD COLUMN "launch_command" TEXT,
  ADD COLUMN "command_status" TEXT NOT NULL DEFAULT 'none',
  ADD COLUMN "command_error" TEXT;

ALTER TABLE "host_agent_reports"
  ADD COLUMN "tailscale_ip" TEXT,
  ADD COLUMN "rdp_enabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "host_agent_version" TEXT,
  ADD COLUMN "executable_paths" JSONB NOT NULL DEFAULT '{}'::jsonb;
