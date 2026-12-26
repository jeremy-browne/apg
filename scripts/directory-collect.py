"""Collect public CASA result pages for offline review. No CAPTCHA automation or retries."""
import argparse
import re
import time
from pathlib import Path
from playwright.sync_api import sync_playwright


def collect(folder: Path):
    url = 'https://www.casa.gov.au/search-centre/aviation-medical-contacts'
    folder.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='chrome')
        page = browser.new_page()
        count = 0
        total = None
        for number in range(200):
            destination = folder / f'{number:03d}.html'
            if destination.exists():
                raise ValueError('Use a fresh output directory')
            target = url + (f'?page={number}' if number else '')
            if number:
                time.sleep(2)
            page.goto(target, wait_until='domcontentloaded')
            page.locator('.card-search-results-table').first.wait_for(timeout=15000)
            match = re.search(r'Showing (\d+) - (\d+) of ([\d,]+) results', page.locator('body').inner_text())
            if not match:
                raise ValueError('Missing result count')
            start, end, expected = (int(v.replace(',', '')) for v in match.groups())
            if total is None:
                total = expected
            count += page.locator('.card-search-results-table').count()
            if start != number*10+1 or count != end or expected != total or end>total:
                raise ValueError('Unexpected pagination or totals')
            # Retain only public cards, totals and pagination for offline reconciliation.
            fragment = page.locator('.card-search-results-table,.pager__item--next').evaluate_all(
                "elements => elements.map(e=>e.outerHTML).join('\\n')")
            destination.write_text(f'<p>{match.group()}</p>\n'+fragment, encoding='utf8')
            print(f'{count}/{total}', flush=True)
            if count == total:
                return
        raise ValueError('Unexpected directory size')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('folder', type=Path)
    collect(parser.parse_args().folder)
