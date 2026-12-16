"""Shared readers for country names and sparse XLSX sheets."""
import re
from xml.etree import ElementTree as ET
from zipfile import ZipFile

from archives import ROOT

NAMESPACE = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
NAMES = {name: iso for iso, name in re.findall(
    r"\['([A-Z]{3})', '([^']+)',", (ROOT / 'src/data/countries.ts').read_text())}

def cells(data, sheet, tag):
    """Read the XLSX archive without a runtime spreadsheet dependency."""
    with data.open('xl/' + sheet + '.xml') as content:
        for _, node in ET.iterparse(content):
            if node.tag == NAMESPACE + tag:
                yield node
                node.clear()


def records(path, number):
    with ZipFile(path) as book:
        words = [''.join(n.itertext()) for n in cells(book, 'sharedStrings', 'si')]
        for row in cells(book, f'worksheets/sheet{number}', 'row'):
            values = {}
            for cell in row:
                key = cell.attrib['r'][:-len(row.attrib['r'])]
                v = cell.findtext(NAMESPACE + 'v', '')
                if v:
                    values[key] = words[int(v)] if cell.get('t') == 's' else v
            if values:
                yield values

