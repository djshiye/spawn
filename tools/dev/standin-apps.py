#!/usr/bin/env python3
"""Stand-in apps for the headless sandbox (tools/dev-shell-inner.sh): what seed.ini pins and the scenarios look for.

usage: standin-apps.py <applications folder>

Every app below that this computer does not have (neither its file nor another app of that name) gets a .desktop file
in the folder, so the scenarios find the same apps on every computer, also in a container that has none. They only
start /usr/bin/true.
"""

import os
import sys
from pathlib import Path

# file name (without .desktop) | name | generic name | category | comment
APPS = """
steam|Steam||Game|Play your games
com.anthropic.Claude|Claude||Utility|
husk|Husk||Network|
slack|Slack||Network|Team communication
Zoom|Zoom||Network|Video meetings
code|Visual Studio Code|Text Editor|Development|Code editing
obsidian|Obsidian||Office|Knowledge base
eden|Eden||Game|
com.heroicgameslauncher.hgl|Heroic Games Launcher||Game|Open source games launcher
com.usebottles.bottles|Bottles||Utility|Run Windows software
org.prismlauncher.PrismLauncher|Prism Launcher||Game|Minecraft launcher
com.discordapp.Discord|Discord|Internet Messenger|Network|Chat for communities
SPT - Server|SPT - Server||Game|
SPT - Launcher|SPT - Launcher||Game|
org.mozilla.firefox|Firefox|Web Browser|Network|Browse the web
thunderbird|Thunderbird|Mail Client|Network|Send and receive mail
org.signal.Signal|Signal||Network|Private messenger
org.gnome.Nautilus|Files||System|Access and organise files
org.gnome.Ptyxis|Ptyxis|Terminal|System|Use the command line
org.gnome.Settings|Settings||Settings|Configure the desktop
org.gnome.Software|Software||System|Install and update apps
com.mattjakeman.ExtensionManager|Extension Manager||Utility|Install GNOME extensions
com.github.tchx84.Flatseal|Flatseal||Utility|Manage Flatpak permissions
org.gnome.Boxes|Boxes|Virtual Machine Viewer|System|Virtualisation made simple
org.gnome.SystemMonitor|System Monitor||System|View system resources
org.gnome.Calculator|Calculator||Utility|Perform calculations
org.gnome.Calendar|Calendar||Office|Manage your schedule
org.gnome.Characters|Characters||Utility|Find unusual characters
org.gnome.Chess|Chess||Game|Play chess
org.gnome.Sudoku|Sudoku||Game|Test your logic skills
org.gnome.Clocks|Clocks||Utility|Keep track of time
org.gnome.Contacts|Contacts||Office|Manage your contacts
org.gnome.Maps|Maps||Education|Find places around the world
org.gnome.Weather|Weather||Utility|Show the weather forecast
org.gnome.TextEditor|Text Editor||Utility|Edit text files
org.gnome.Loupe|Image Viewer||Graphics|View images
org.gnome.Music|Music||AudioVideo|Play your music
org.gnome.Totem|Videos||AudioVideo|Play films
org.gimp.GIMP|GIMP|Image Editor|Graphics|Create images and edit photographs
org.libreoffice.Writer|LibreOffice Writer|Word Processor|Office|Write letters and reports
"""


def installed():
    """The file names and the app names (Name= of the main section) of the apps this computer has."""
    files, names = set(), set()
    for data in os.environ.get("XDG_DATA_DIRS", "/usr/local/share:/usr/share").split(":"):
        for path in Path(data, "applications").glob("*.desktop"):
            files.add(path.stem)
            for line in path.read_text(errors="replace").splitlines():
                if line.startswith("Name="):
                    names.add(line[len("Name="):])
                    break
    return files, names


def main():
    if len(sys.argv) != 2 or sys.argv[1].startswith("-"):   # (a folder once ended up in the repository named "--help")
        sys.exit(__doc__.strip())
    folder = Path(sys.argv[1])
    files, names = installed()
    for line in APPS.strip().splitlines():
        app, name, generic, category, comment = line.split("|")
        if app in files or name in names:
            continue
        entry = [
            "[Desktop Entry]", "Type=Application", f"Name={name}", "Exec=/usr/bin/true",
            "Icon=application-x-executable", f"Categories={category};",
        ]
        if generic:
            entry.append(f"GenericName={generic}")
        if comment:
            entry.append(f"Comment={comment}")
        (folder / f"{app}.desktop").write_text("\n".join(entry) + "\n")


if __name__ == "__main__":
    main()
