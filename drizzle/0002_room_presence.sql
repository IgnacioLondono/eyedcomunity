CREATE TABLE IF NOT EXISTS `room_presence` (
  `room_id` varchar(64) NOT NULL DEFAULT 'garden-house',
  `user_id` varchar(25) NOT NULL,
  `display_name` varchar(80) NOT NULL,
  `avatar_url` varchar(512) NULL,
  `x` double NOT NULL,
  `y` double NOT NULL,
  `facing` tinyint NOT NULL DEFAULT 1,
  `sitting` tinyint NOT NULL DEFAULT 0,
  `seat_key` varchar(64) NULL,
  `speaking` tinyint NOT NULL DEFAULT 0,
  `mic_on` tinyint NOT NULL DEFAULT 1,
  `zone_id` varchar(32) NULL,
  `updated_at` timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`room_id`, `user_id`),
  KEY `room_presence_updated_idx` (`room_id`, `updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
