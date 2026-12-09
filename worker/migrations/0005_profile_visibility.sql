-- Migration 0005: who can see a profile.
-- 1 = other signed-in people can open the profile and see the library lists (the default), 0 = only the owner can.
-- The default of 1 also applies to every account that exists today, so existing profiles become visible when this
-- is applied. Owners switch it off on the Profile tab.
-- Once this has been applied to the remote database, add a new numbered file instead of editing it.

ALTER TABLE users ADD COLUMN profile_public INTEGER NOT NULL DEFAULT 1 CHECK (profile_public IN (0, 1));
