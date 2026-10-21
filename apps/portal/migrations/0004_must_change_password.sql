-- Invited accounts start with the shared default password and must change it at first sign-in.
ALTER TABLE account ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;
