# Security policy

PDF Leafmark promises that your files never leave your browser. A security issue is anything that could break that promise or harm the people who use the site.

## Reporting a vulnerability

Please **do not open a public issue**. Report privately instead, in either of these ways:

- GitHub's [private vulnerability reporting](https://github.com/Pdf-Leafmark/pdfleafmark/security/advisories/new) for this repository
- Email `contact@pdfleafmark.com`

Include the steps to reproduce it, the browser and version you used, and the impact you expect. If the issue needs a PDF to trigger it, describe how to create the file, or attach one that contains no private information.

You can expect a first reply within a week. Please give us a reasonable amount of time to fix the issue before you disclose it publicly. We are happy to credit you in the fix unless you would rather stay anonymous.

## In scope

- Anything that lets file data (bytes, file names, page text, metadata, or passwords) leave the browser
- Cross-site scripting, or bypassing the Content-Security-Policy
- Malicious PDFs that run code, or that hang or crash the tab in a way the site does not handle
- Problems in the build or deployment that could ship code that is not in this repository

## Supported versions

Only the live site and the `main` branch are supported. Fixes are deployed to the live site and are not backported.
