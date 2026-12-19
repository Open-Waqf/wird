# Security

Wird works offline. It has no server, no account and no analytics: nothing is sent to us.

So a security problem here is most likely one of these:

- The app or the website sends or keeps something it should not.
- A way to make the app run code or show content it should not, for example through its offline cache.
- A way to change the adhkar texts that users see, without it being a change in this repository.
- A weakness in how the app is built and published: the GitHub Actions of this repository, the website deploy, the
  Android build.

## How to report a problem

Please do not open a public issue for a security problem. Use one of these two private ways:

- On GitHub: the "Report a vulnerability" button in the Security tab of this repository.
- By email: security@open-waqf.org

Say what you found, how to make it happen again, and on which device, browser and app version.

We aim to answer within 7 days. Once a fix is released, the problem is described in the release notes, with your
name if you wish.

## Which versions get fixes

Only the latest release, on the website and on Google Play.

## What is not a security problem

- A mistake in a text, a translation or a source. That matters a lot, but it is not secret: open a normal issue.
- Problems that need a phone or a browser that is already taken over (rooted phone, malware, a hostile browser
  extension).
- Flaws in the browser, in Android or in a library itself: please report them to their authors, and tell us so we
  update.
