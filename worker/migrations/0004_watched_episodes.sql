-- Migration 0004: which individual episodes a user has watched.
-- One short text per library entry instead of one database row per episode, so marking a series with a thousand
-- episodes costs one write. The text lists ranges per season, for example '1:1-12,14;2:1-3;0:2'
-- (season 1: episodes 1 to 12 and 14, season 2: episodes 1 to 3, season 0 = Specials: episode 2).
--
-- NULL means "never ticked individually": then `episodes_watched` is read as "the first N episodes, in order",
-- so every library entry that exists today keeps working without any conversion.
-- Once an entry has a text, `episodes_watched` is kept equal to the number of episodes in it (Specials not counted),
-- which is the number the library and the Stats tab read.
-- Once this has been applied to the remote database, add a new numbered file instead of editing it.

ALTER TABLE library_entries ADD COLUMN watched TEXT;
