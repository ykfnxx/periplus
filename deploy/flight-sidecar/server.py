import json
import re
import subprocess
import sys
import threading
import time
from datetime import date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

lock = threading.Lock()
last_request = 0.0


def search(origin, destination, day):
    from fli.models import (
        Airport, FlightSearchFilters, FlightSegment, MaxStops, PassengerInfo, SeatType
    )
    from fli.search import SearchFlights

    segment = FlightSegment(
        departure_airport=[[Airport[origin], 0]],
        arrival_airport=[[Airport[destination], 0]],
        travel_date=day,
    )
    filters = FlightSearchFilters(
        passenger_info=PassengerInfo(adults=1),
        flight_segments=[segment],
        seat_type=SeatType.ECONOMY,
        stops=MaxStops.NON_STOP,
    )
    schedules = [schedule(f.legs[0]) for f in SearchFlights().search(filters) if len(f.legs) == 1]
    return {"flights": [item for item in schedules if item is not None]}


def schedule(leg):
    if not leg.flight_number:
        return None
    number = str(leg.flight_number).strip()
    # fli enum values are display names. Keys hold the IATA codes, with an
    # underscore when the first character is a digit.
    if number.isdigit():
        number = leg.airline.name.lstrip("_") + number
    return {
        "flightNumber": number,
        "fromIata": leg.departure_airport.name,
        "toIata": leg.arrival_airport.name,
        "departTime": leg.departure_datetime.isoformat(),
        "arriveTime": leg.arrival_datetime.isoformat(),
        "durationMinutes": leg.duration,
    }


class Handler(BaseHTTPRequestHandler):
    def reply(self, status, payload):
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        global last_request
        endpoint = urlsplit(self.path)
        if endpoint.path == "/health":
            return self.reply(200, {"status": "ready"})
        if endpoint.path != "/flights":
            return self.reply(404, {"error": "Unknown endpoint"})
        query = parse_qs(endpoint.query)
        try:
            origin, destination, day = [query[key][0] for key in ("origin", "destination", "date")]
            if not all(re.fullmatch("[A-Z]{3}", code) for code in (origin, destination)):
                raise ValueError
            if date.fromisoformat(day).isoformat() != day:
                raise ValueError
        except (ValueError, KeyError):
            return self.reply(400, {"error": "Use IATA airport codes and an ISO travel date"})

        if not lock.acquire(blocking=False):
            return self.reply(429, {"error": "Another flight query is active"})
        try:
            if time.monotonic() - last_request < 1:
                return self.reply(429, {"error": "Flight provider rate limit"})
            last_request = time.monotonic()
            # Bound the upstream library's own retry time.
            result = subprocess.run(
                [sys.executable, __file__, origin, destination, day],
                timeout=8, capture_output=True, check=True,
            )
            payload = json.loads(result.stdout)
        except (subprocess.SubprocessError, ValueError):
            return self.reply(503, {"error": "Live flight schedule unavailable"})
        finally:
            lock.release()
        self.reply(200, payload)


if __name__ == "__main__":
    if len(sys.argv) == 4:
        print(json.dumps(search(*sys.argv[1:])))
    else:
        ThreadingHTTPServer(("0.0.0.0", 8000), Handler).serve_forever()
