# Presenting a review-pr report on Claude Code

1. Write the complete report as a self-contained HTML file in the run's temporary review directory.
   Use inline CSS and inline SVG diagrams only; load no external scripts, fonts, images, or network
   resources.
2. Publish the file with the `Artifact` tool. Pass `file_path` set to the absolute path of the HTML
   file, a literal emoji `favicon`, and a short `title` and `description` that name the pull request
   and the recommendation. The tool returns a page URL; include that URL in the final message.
3. If the `Artifact` tool is unavailable or publication fails, open the HTML file in the default
   browser and print its absolute path. Use `xdg-open` on Linux, `open` on macOS, or
   `cmd.exe /c start ""` on Windows.
4. Never post the report to the pull request.
