"""Keeps a copy of the process's own invented sample run at each point where a person is asked something.

python3 play.py <the process's e2e-derivation folder> <folder to make>
"""
import shutil
import sys
from pathlib import Path
from unittest import mock

code, out = Path(sys.argv[1]).resolve(), Path(sys.argv[2])
sys.path[:0] = [str(code), str(code / "review-page/sample")]
import make as sample
from source_derivation.core import feed
from source_derivation.core.store import Work
from tests import test_structure

out.mkdir(parents=True)
answer, new, points, opened = sample.answer, sample.new, [], []


def begin(folder):
    """The process opens its feed only for a command, and this calls its parts directly."""
    new(folder)
    opened.append(feed.opened(Work(folder), "Structure"))
    opened[0].__enter__()


def keep(w, items, choose):
    if items := list(items):
        points.append(1)
        feed.enter("Calibration" if items[0]["record"] == "Calibration answer" else items[0]["stage"])
        sample.review.write(w)
        shutil.copytree(w.p("."), out / f"{len(points):02}" / sample.NAME)
    answer(w, items, choose)


sample.answer, sample.new = keep, begin
(out / "end").mkdir()
with mock.patch.object(sample.structure.parse, "read", test_structure.kept):
    sample.make(out / "end" / sample.NAME)
opened[0].__exit__(None, None, None)
