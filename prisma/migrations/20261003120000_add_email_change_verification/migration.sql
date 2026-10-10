ALTER TABLE `users`
  ADD COLUMN `pendingEmail` VARCHAR(191) NULL,
  ADD COLUMN `emailChangeToken` VARCHAR(191) NULL,
  ADD COLUMN `emailChangeExpires` DATETIME(3) NULL;

CREATE UNIQUE INDEX `users_emailChangeToken_key` ON `users`(`emailChangeToken`);
