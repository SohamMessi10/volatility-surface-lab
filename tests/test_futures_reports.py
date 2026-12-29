"""Offline research delivery and command-line input boundaries."""

import json
from pathlib import Path

import pytest

from volsurface.residuals import write_replay
from volsurface.stat_arb import main


@pytest.mark.parametrize(
    "args", [["--quotes", "book.csv"], ["--news", "news.csv"], ["--include-demo"]]
)
def test_empty_inputs(tmp_path, args, capsys):
    page = tmp_path / "report.html"
    assert main([*args, "-o", str(page)]) == 3
    assert "empty mode" in capsys.readouterr().err
    assert not page.exists()


def test_simulation_isolated(tmp_path, capsys):
    daily = tmp_path / "input.csv"
    daily.write_text("date,high,low,close\n")
    page = tmp_path / "report.html"
    assert main(["--simulate", "--daily", str(daily), "-o", str(page)]) == 3
    assert "cannot be paired" in capsys.readouterr().err
    assert not page.exists()


@pytest.mark.parametrize("option", ["--quotes", "--news"])
def test_external_supplement(tmp_path, option, capsys):
    page = tmp_path / "report.html"
    assert main(["--simulate", option, "external.csv", "-o", str(page)]) == 3
    assert "require --bars or --yahoo" in capsys.readouterr().err
    assert not page.exists()


def test_failed_refresh(tmp_path):
    page = tmp_path / "report.html"
    page.write_text("prior successful report")
    bars = tmp_path / "bars.csv"
    bars.write_text("no,prices\n")
    assert main(["--bars", str(bars), "-o", str(page)]) == 3
    assert page.read_text() == "prior successful report"


@pytest.mark.parametrize("option", ["--daily", "--news", "--quotes", "--bars"])
def test_alias(tmp_path, option, capsys):
    csv = tmp_path / "observations.csv"
    csv.write_text("preserve original data")
    alias = tmp_path / "page.html"
    alias.symlink_to(csv)
    args = ["--bars", "unused.csv"] if option in {"--news", "--quotes"} else []
    assert main([*args, option, str(csv), "-o", str(alias)]) == 3
    assert "output must differ" in capsys.readouterr().err
    assert csv.read_text() == "preserve original data"


def test_missing_path(tmp_path, capsys):
    path = tmp_path / "missing.csv"
    page = tmp_path / "report.html"
    assert main(["--daily", str(path), "-o", str(page)]) == 3
    assert path.name in capsys.readouterr().err
    assert not page.exists()


def test_spreadsheet_encoding(tmp_path):
    csv = tmp_path / "observations.csv"
    data = "date,high,low,close\n2024-01-02,11,9,10\n"
    csv.write_text(data, encoding="utf-8-sig")
    page = tmp_path / "page.html"
    assert main(["--daily", str(csv), "-o", str(page)]) == 0
    payload = json.loads(
        page.read_text().split('type="application/json">', 1)[1].split("</script>", 1)[0]
    )
    assert payload["dailyCSV"] == data
    assert payload["rows"] == []


def test_invalid_source(tmp_path):
    output = tmp_path / "unlabeled.html"
    with pytest.raises(ValueError, match="unknown replay source"):
        write_replay(output, [], None, source="unverified")
    assert not output.exists()


def test_offline_assets(tmp_path):
    path = tmp_path / "research" / "report.html"
    assert main(["--empty", "-o", str(path)]) == 0
    assert "<script src=" not in path.read_text().lower()


def test_published_report(tmp_path):
    path = tmp_path / "report.html"
    assert main(["--empty", "--link-options", "-o", str(path)]) == 0
    published = Path(__file__).resolve().parents[1] / "docs" / "residuals.html"
    assert published.read_text(encoding="utf-8") == path.read_text(encoding="utf-8")
