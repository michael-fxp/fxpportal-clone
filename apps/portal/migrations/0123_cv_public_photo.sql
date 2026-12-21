-- Issue #695 (epic #703): the CV Generator `?cv=` link carries a public photo URL instead of image data.
-- Additive: one nullable column, no change to existing rows.
-- player_cv_answers.public_photo_key: the R2 key `cv-photos/<uuid>.<ext>` of the public copy of the form photo, made when the player sends the CV to the team (the portal serves it with no cookie
--   at /cv-photos/<uuid>.<ext>). NULL on every older row and whenever the player has no form photo or the copy was deleted (photo replaced, Anonymise, CV deleted). Set by the server only: it is not
--   part of the answers the player saves.
ALTER TABLE player_cv_answers ADD COLUMN public_photo_key TEXT;
