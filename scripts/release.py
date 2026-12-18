"""Publica um release com atualização automática.

    python scripts/release.py 0.1.3 <pasta> notas.md

<pasta> tem os três arquivos da versão: Pilothouse_<v>_x64-setup.exe (build local ou do CI),
Pilothouse_<v>_universal.dmg e Pilothouse_universal.app.tar.gz (artefato "pilothouse-macos" do CI).

Assina o .exe e o .app.tar.gz com a chave do atualizador (fica só nesta máquina:
~/.tauri/pilothouse.key, ou TAURI_SIGNING_PRIVATE_KEY_PATH), monta o latest.json que o app consulta
e cria o release no GitHub com tudo, marcado como o mais recente.
"""
import datetime
import hashlib
import json
import os
import pathlib
import subprocess
import sys

REPO = "fullmetalpedro/pilothouse"


def sign(key: str, ver: str, f: pathlib.Path) -> str:
    sig = pathlib.Path(str(f) + ".sig")
    sig.unlink(missing_ok=True)
    subprocess.run(["npx", "tauri", "signer", "sign", "-f", key, "-p", "", "--app-version", ver, str(f)], check=True, shell=os.name == "nt", capture_output=True)
    return sig.read_text().strip()


def main():
    ver, folder, notes = sys.argv[1], pathlib.Path(sys.argv[2]), pathlib.Path(sys.argv[3])
    key = os.environ.get("TAURI_SIGNING_PRIVATE_KEY_PATH") or str(pathlib.Path.home() / ".tauri" / "pilothouse.key")
    exe = folder / f"Pilothouse_{ver}_x64-setup.exe"
    dmg = folder / f"Pilothouse_{ver}_universal.dmg"
    tgz = folder / "Pilothouse_universal.app.tar.gz"
    for f in (exe, dmg, tgz):
        if not f.exists():
            sys.exit(f"falta {f}")
    # o nome do pacote do Mac leva a versão, para o link de cada release ser único
    mac = folder / f"Pilothouse_{ver}_universal.app.tar.gz"
    tgz.replace(mac)

    url = lambda f: f"https://github.com/{REPO}/releases/download/v{ver}/{f.name}"
    mac_entry = {"signature": sign(key, ver, mac), "url": url(mac)}
    latest = {
        "version": ver,
        "notes": notes.read_text(encoding="utf-8"),
        "pub_date": datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        "platforms": {
            "windows-x86_64": {"signature": sign(key, ver, exe), "url": url(exe)},
            "darwin-x86_64": mac_entry,
            "darwin-aarch64": mac_entry,
        },
    }
    (folder / "latest.json").write_text(json.dumps(latest, ensure_ascii=False, indent=2), encoding="utf-8")
    sums = "".join(f"{hashlib.sha256(f.read_bytes()).hexdigest()} *{f.name}\n" for f in (exe, dmg))
    (folder / "SHA256SUMS.txt").write_text(sums)

    files = [str(folder / n) for n in (exe.name, dmg.name, mac.name, "latest.json", "SHA256SUMS.txt")]
    subprocess.run(["gh", "release", "create", f"v{ver}", "--repo", REPO, "--title", f"Pilothouse {ver}", "--notes-file", str(notes), "--latest", *files], check=True)
    print("publicado", ver)


if __name__ == "__main__":
    main()
