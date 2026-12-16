CREATE TABLE IF NOT EXISTS `circle_post_reactions` (
  `post_id` char(36) NOT NULL,
  `user_id` varchar(25) NOT NULL,
  `emoji` varchar(16) NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`post_id`, `user_id`, `emoji`),
  KEY `circle_post_reactions_user_idx` (`user_id`),
  CONSTRAINT `circle_post_reactions_post_fk` FOREIGN KEY (`post_id`) REFERENCES `circle_posts` (`id`) ON DELETE CASCADE,
  CONSTRAINT `circle_post_reactions_user_fk` FOREIGN KEY (`user_id`) REFERENCES `community_users` (`discord_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `circle_post_comments` (
  `id` char(36) NOT NULL,
  `post_id` char(36) NOT NULL,
  `author_id` varchar(25) NOT NULL,
  `content` text NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `circle_post_comments_post_idx` (`post_id`, `created_at`),
  KEY `circle_post_comments_author_idx` (`author_id`),
  CONSTRAINT `circle_post_comments_post_fk` FOREIGN KEY (`post_id`) REFERENCES `circle_posts` (`id`) ON DELETE CASCADE,
  CONSTRAINT `circle_post_comments_author_fk` FOREIGN KEY (`author_id`) REFERENCES `community_users` (`discord_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
