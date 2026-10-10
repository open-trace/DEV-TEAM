CREATE TABLE `login_devices` (
  `id` VARCHAR(191) NOT NULL,
  `userId` VARCHAR(191) NOT NULL,
  `deviceKey` VARCHAR(191) NOT NULL,
  `label` VARCHAR(191) NULL,
  `lastIp` VARCHAR(191) NULL,
  `lastSeenAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE UNIQUE INDEX `login_devices_userId_deviceKey_key` ON `login_devices`(`userId`, `deviceKey`);

ALTER TABLE `login_devices`
  ADD CONSTRAINT `login_devices_userId_fkey`
  FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
