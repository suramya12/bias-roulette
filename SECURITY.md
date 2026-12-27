# Security

**Please do not open a public issue for a security problem.** Report it here, where only the maintainer sees it: [Report a vulnerability](https://github.com/suramya12/bias-roulette/security/advisories/new). It is also under **Security** at the top of the repository. You need a GitHub account.

Write what an attacker can do, the steps to repeat it, your system, and the version (at the end of **Settings** in the game). Problems are repaired in the newest release only.

## The companion

This is the part that matters most, because it is a program on your own computer: it answers a browser, writes files and starts yt-dlp and ffmpeg. It should never be possible

- that another web page, or another computer on the network, reads from it or makes it do something;
- that it reads or writes a file outside its library folder and the game's published files;
- that it asks for anything but a YouTube video, or runs a command that comes from a title or a link;
- that it reads browser cookies or signs in anywhere.

How that is prevented is described in [companion/README.md](companion/README.md#what-it-does-not-do) and in [companion/bias_companion/guard.py](companion/bias_companion/guard.py).

A fault in yt-dlp or ffmpeg themselves belongs to those projects.

## The site

It is a set of files without a server, an account or a database. Your collection stays in your browser. A link or a restored file that makes the page run foreign code, or send something to another site, is a security problem too. The only other sites the page may use are YouTube for videos and their pictures, and Wikimedia for photos.
