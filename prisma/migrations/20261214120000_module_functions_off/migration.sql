-- The functions a person turned off inside a module that's on. Additive:
-- empty means every function on.
ALTER TABLE "UserModule" ADD COLUMN "functionsOff" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
