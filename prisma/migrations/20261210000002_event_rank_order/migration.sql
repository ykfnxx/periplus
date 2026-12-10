-- A reorder assigns all affected final ranks in one UPDATE. Check uniqueness
-- at statement end so swapped ranks need no temporary rows or link rebuild.
ALTER TABLE "JourneyEvent" ADD CONSTRAINT "JourneyEvent_journeyId_rank_key"
  UNIQUE USING INDEX "JourneyEvent_journeyId_rank_key" DEFERRABLE INITIALLY IMMEDIATE;
