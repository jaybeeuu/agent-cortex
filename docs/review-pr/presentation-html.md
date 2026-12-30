# Presenting a review-pr report in a browser

1. Write the complete report as a self-contained HTML file in the run's temporary review directory.
   Use inline CSS and inline SVG diagrams only; load no external scripts, fonts, images, or network
   resources.
2. Open it in the default browser with the platform opener: `xdg-open <file>` on Linux,
   `open <file>` on macOS, or `cmd.exe /c start "" <file>` on Windows. Choose the command from the
   operating system the session detects.
3. If no opener works, print the absolute path and ask the user to open it.
4. Never post the report to the pull request.
