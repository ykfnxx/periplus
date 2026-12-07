from datetime import datetime
from enum import Enum
from types import SimpleNamespace
from unittest import TestCase

from server import schedule


class FlightScheduleTest(TestCase):
    def test_fli_enum_keys_identify_the_carrier_and_airports(self):
        # Sample from fli 0.11.1 for PVG to SIN, 2026-12-09.
        carriers = Enum("Airline", {"_9C": "Spring Airlines"})
        airports = Enum("Airport", {"PVG": "Shanghai Pudong International Airport", "SIN": "Singapore Changi International Airport"})
        leg = SimpleNamespace(
            airline=carriers["_9C"], flight_number="7677",
            departure_airport=airports.PVG, arrival_airport=airports.SIN,
            departure_datetime=datetime(2026, 12, 9, 10, 30),
            arrival_datetime=datetime(2026, 12, 9, 16, 40), duration=370,
        )
        row = schedule(leg)
        self.assertEqual((row["flightNumber"], row["fromIata"], row["toIata"]), ("9C7677", "PVG", "SIN"))
        leg.flight_number = None
        self.assertIsNone(schedule(leg))
