-- Production already stores this column as LONGTEXT; the schema said TEXT. This brings
-- the two back in line so a future `prisma db push` cannot shrink the column and cut
-- long answers short.
ALTER TABLE `messages`
  MODIFY `content` LONGTEXT NOT NULL;
