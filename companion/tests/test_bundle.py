import runpy
from pathlib import Path

from bias_companion import sitefiles

BUNDLE = runpy.run_path(str(Path(__file__).resolve().parents[1] / "scripts" / "bundle.py"))


def test_an_installed_package_finds_the_game_inside_it(tmp_path, monkeypatch):
    package = tmp_path / "Lib" / "site-packages" / "bias_companion"
    package.mkdir(parents=True)
    BUNDLE["copy_game"](package / "site")
    monkeypatch.setattr(sitefiles, "__file__", str(package / "sitefiles.py"))
    site = sitefiles.Site(sitefiles.find_site())
    assert site.root == package / "site"
    assert len(site.songs) > 5000 and b"/_companion/companion.js" in site.read("/kpop/")[1]


def test_a_clone_uses_its_own_game_and_not_an_old_copy():
    assert sitefiles.find_site() == Path(__file__).resolve().parents[2]
