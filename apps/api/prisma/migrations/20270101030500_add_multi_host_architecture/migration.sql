CREATE TABLE "host_capabilities" (
  "id" UUID NOT NULL, "group_id" UUID NOT NULL, "user_id" UUID NOT NULL,
  "software_name" TEXT NOT NULL, "executable_path" TEXT,
  "tailscale_ip" TEXT, "rdp_enabled" BOOLEAN NOT NULL DEFAULT false,
  "smb_share_uri" TEXT, "sftp_host" TEXT, "sftp_port" INTEGER NOT NULL DEFAULT 22,
  "sftp_username" TEXT, "cloud_sync_enabled" BOOLEAN NOT NULL DEFAULT false,
  "project_root_path" TEXT, "reported_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "host_capabilities_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "host_capabilities_group_user_software_key" ON "host_capabilities"("group_id","user_id","software_name");
CREATE INDEX "host_capabilities_group_software_reported_idx" ON "host_capabilities"("group_id","software_name","reported_at");

CREATE TABLE "project_hosts" (
  "group_id" UUID NOT NULL, "host_user_id" UUID NOT NULL,
  "project_root_path" TEXT NOT NULL, "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "project_hosts_pkey" PRIMARY KEY ("group_id")
);

CREATE TABLE "host_commands" (
  "id" UUID NOT NULL, "group_id" UUID NOT NULL, "target_host_id" UUID NOT NULL,
  "viewer_user_id" UUID NOT NULL, "command_type" TEXT NOT NOT NULL,
  "software_name" TEXT, "command" TEXT NOT NULL, "project_root_path" TEXT,
  "status" TEXT NOT NULL DEFAULT 'pending', "error" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completed_at" TIMESTAMP(3),
  CONSTRAINT "host_commands_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "host_commands_target_status_idx" ON "host_commands"("group_id","target_host_id","status","created_at");

CREATE TABLE "control_leases" (
  "id" UUID NOT NULL, "group_id" UUID NOT NULL, "host_user_id" UUID NOT NULL,
  "viewer_user_id" UUID NOT NULL, "software_name" TEXT NOT NULL,
  "lease_expires_at" TIMESTAMP(3) NOT NULL, "status" TEXT NOT NOT NULL DEFAULT 'active',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "control_leases_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "control_leases_active_idx" ON "control_leases"("group_id","host_user_id","software_name","status","lease_expires_at");
CREATE UNIQUE INDEX "control_leases_active_unique" ON "control_leases"("group_id","host_user_id","software_name") WHERE status = 'active';

CREATE TABLE "root_sync_manifests" (
  "id" UUID NOT NULL, "group_id" UUID NOT NULL, "host_user_id" UUID NOT NULL,
  "root_path" TEXT NOT NULL, "manifest_json" JSONB NOT NULL,
  "checksum" TEXT NOT NULL, "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "root_sync_manifests_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "root_sync_manifests_group_host_root_key" ON "root_sync_manifests"("group_id","host_user_id","root_path");

CREATE TABLE "project_file_locks" (
  "group_id" UUID NOT NULL, "path" TEXT NOT NULL, "user_id" UUID NOT NULL,
  "expires_at" TIMESTAMP(3) NOT NULL, "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "project_file_locks_pkey" PRIMARY KEY ("group_id","path")
);

ALTER TABLE "host_capabilities" ADD CONSTRAINT "host_capabilities_group_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "host_capabilities" ADD CONSTRAINT "host_capabilities_user_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "project_hosts" ADD CONSTRAINT "project_hosts_group_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "project_hosts" ADD CONSTRAINT "project_hosts_host_fkey" FOREIGN KEY ("host_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "host_commands" ADD CONSTRAINT "host_commands_group_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "host_commands" ADD CONSTRAINT "host_commands_target_fkey" FOREIGN KEY ("target_host_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "host_commands" ADD CONSTRAINT "host_commands_viewer_fkey" FOREIGN KEY ("viewer_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "control_leases" ADD CONSTRAINT "control_leases_group_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "control_leases" ADD CONSTRAINT "control_leases_host_fkey" FOREIGN KEY ("host_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "control_leases" ADD CONSTRAINT "control_leases_viewer_fkey" FOREIGN KEY ("viewer_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "root_sync_manifests" ADD CONSTRAINT "root_sync_manifests_group_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "root_sync_manifests" ADD CONSTRAINT "root_sync_manifests_host_fkey" FOREIGN KEY ("host_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "project_file_locks" ADD CONSTRAINT "project_file_locks_group_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "project_file_locks" ADD CONSTRAINT "project_file_locks_user_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
