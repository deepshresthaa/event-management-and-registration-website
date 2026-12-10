import csv
import json
import random
import re
import time
from datetime import date, datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path

import requests
from bs4 import BeautifulSoup


BASE_URL = "https://www.nepvents.com/community"
MAX_RATE_LIMIT_RETRIES = 5
INITIAL_BACKOFF_SECONDS = 5
MAX_BACKOFF_SECONDS = 60
REQUEST_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml",
    "Accept-Language": "en-US,en;q=0.9",
}


def parse_iso_date(value):
    if not value:
        return None
    return datetime.fromisoformat(str(value).replace("Z", "+00:00")).date()


def format_location(location):
    if not location:
        return ""
    locations = location if isinstance(location, list) else [location]
    names = []
    for item in locations:
        if isinstance(item, dict):
            name = item.get("name")
            if name:
                names.append(name)
        elif item:
            names.append(str(item))
    return "; ".join(dict.fromkeys(names))


def event_types(attendance_mode):
    attendance = str(attendance_mode or "")
    if "Mixed" in attendance:
        return ["online", "offline"]
    if "Offline" in attendance:
        return ["offline"]
    if "Online" in attendance:
        return ["online"]
    return []


def tags_from_keywords(keywords):
    if isinstance(keywords, list):
        values = keywords
    else:
        values = re.split(r"[,;]", keywords or "")
    return [value.strip() for value in values if value and value.strip()]


def image_from_event(event):
    images = event.get("image") or []
    if isinstance(images, str):
        images = [images]
    if isinstance(images, list) and images:
        return images[-1] if len(images) > 1 else images[0]
    return ""


def nested_jsonld_objects(value):
    if isinstance(value, dict):
        yield value
        for nested in value.values():
            yield from nested_jsonld_objects(nested)
    elif isinstance(value, list):
        for nested in value:
            yield from nested_jsonld_objects(nested)


def get_jsonld_events(soup):
    events = []
    for script in soup.find_all("script", type="application/ld+json"):
        try:
            payload = json.loads(script.string or script.get_text())
        except (json.JSONDecodeError, TypeError):
            continue
        for item in nested_jsonld_objects(payload):
            item_type = item.get("@type")
            if isinstance(item_type, list):
                is_event = any(str(kind).lower().endswith("event") for kind in item_type)
            else:
                is_event = str(item_type or "").lower().endswith("event")
            if is_event and item.get("name"):
                events.append(item)
    return events


def retry_delay(response, retry_number):
    retry_after = response.headers.get("Retry-After", "").strip()
    if retry_after.isdigit():
        return float(retry_after)
    if retry_after:
        try:
            retry_at = parsedate_to_datetime(retry_after)
            if retry_at.tzinfo is None:
                retry_at = retry_at.replace(tzinfo=timezone.utc)
            return max(0.0, (retry_at - datetime.now(timezone.utc)).total_seconds())
        except (TypeError, ValueError, OverflowError):
            pass

    backoff = min(
        MAX_BACKOFF_SECONDS,
        INITIAL_BACKOFF_SECONDS * (2**retry_number),
    )
    return backoff + random.uniform(0, 1)


def fetch(session, url):
    for retry_number in range(MAX_RATE_LIMIT_RETRIES + 1):
        response = session.get(url, timeout=30)
        if response.status_code != 429:
            response.raise_for_status()
            return response

        if retry_number == MAX_RATE_LIMIT_RETRIES:
            raise requests.HTTPError(
                f"NepVents continued rate-limiting after "
                f"{MAX_RATE_LIMIT_RETRIES} retries (HTTP 429). Stopping; try again later.",
                response=response,
            )

        delay = retry_delay(response, retry_number)
        print(
            f"NepVents returned HTTP 429; waiting {delay:.1f} seconds "
            f"before retry {retry_number + 1}/{MAX_RATE_LIMIT_RETRIES}."
        )
        time.sleep(delay)

    raise RuntimeError("Rate-limit retry loop ended unexpectedly.")


def normalize_event(event):
    offers = event.get("offers") or {}
    if isinstance(offers, list):
        offers = offers[0] if offers else {}
    cost = offers.get("price")
    currency = offers.get("priceCurrency")
    if cost in (None, ""):
        cost_value = "Not specified"
    elif str(cost) == "0":
        cost_value = "Free"
    else:
        cost_value = f"{currency + ' ' if currency else ''}{cost}"

    organizer = event.get("organizer")
    if isinstance(organizer, dict):
        organizer = organizer.get("name") or organizer.get("url") or ""
    elif organizer is None:
        organizer = ""

    return {
        "title": event.get("name", "").strip(),
        "location": format_location(event.get("location")),
        "event_data": event.get("startDate") or "",
        "registration_ends": event.get("registrationDeadline") or event.get("registration_ends") or "",
        "organizer": organizer,
        "cost": cost_value,
        "type": event_types(event.get("eventAttendanceMode")),
        "tags": tags_from_keywords(event.get("keywords")),
        "description": (event.get("description") or "").strip(),
        "url_to_the_registration": offers.get("url") or event.get("url") or "",
        "image_url_of_the_event": image_from_event(event),
    }


def scrape(start_date, output_dir="data"):
    session = requests.Session()
    session.headers.update(REQUEST_HEADERS)
    output_path = Path(output_dir)
    output_path.mkdir(parents=True, exist_ok=True)

    seen_urls = set()
    records = []
    page = 1

    while True:
        page_url = BASE_URL if page == 1 else f"{BASE_URL}?page={page}"
        response = fetch(session, page_url)
        soup = BeautifulSoup(response.text, "html.parser")
        page_events = get_jsonld_events(soup)

        if not page_events:
            print(f"Stopping at page {page}: no event JSON-LD found.")
            break

        oldest_on_page = None
        for event in page_events:
            event_url = event.get("url") or ""
            if event_url in seen_urls:
                continue
            seen_urls.add(event_url)

            event_date = parse_iso_date(event.get("startDate"))
            if event_date:
                oldest_on_page = event_date if oldest_on_page is None else min(oldest_on_page, event_date)

            if event_date and event_date >= start_date:
                records.append(normalize_event(event))

        if oldest_on_page and oldest_on_page < start_date:
            print(f"Stopping at page {page}: reached events before {start_date.isoformat()}.")
            break

        expected_query = f"page={page + 1}"
        next_link = next(
            (
                link
                for link in soup.find_all("a", href=True)
                if expected_query in str(link["href"])
            ),
            None,
        )
        if not next_link:
            break

        print(f"Scraped page {page}: {len(records)} matching events.")
        page += 1
        time.sleep(5)

    records.sort(key=lambda item: item["event_data"])

    json_path = output_path / "nepvents_events.json"
    json_path.write_text(json.dumps(records, indent=2, ensure_ascii=False), encoding="utf-8")

    csv_path = output_path / "nepvents_events.csv"
    fieldnames = list(records[0].keys()) if records else [
        "title",
        "location",
        "event_data",
        "registration_ends",
        "organizer",
        "cost",
        "type",
        "tags",
        "description",
        "url_to_the_registration",
        "image_url_of_the_event",
    ]
    with csv_path.open("w", newline="", encoding="utf-8") as file:
        writer = csv.DictWriter(file, fieldnames=fieldnames)
        writer.writeheader()
        for record in records:
            csv_record = record.copy()
            csv_record["type"] = json.dumps(record["type"], ensure_ascii=False)
            csv_record["tags"] = json.dumps(record["tags"], ensure_ascii=False)
            writer.writerow(csv_record)

    print(f"Saved {len(records)} events to {json_path} and {csv_path}.")
    return records


if __name__ == "__main__":
    today = date.today()
    try:
        cutoff = today.replace(year=today.year - 2)
    except ValueError:
        cutoff = today.replace(year=today.year - 2, day=28)
    try:
        scrape(cutoff)
    except requests.HTTPError as error:
        if error.response is not None and error.response.status_code == 429:
            raise SystemExit(str(error)) from None
        raise
