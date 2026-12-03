# Terminal shot for the "Built with Kiro" segment: real files and a real kiro-cli call
Output video/raw/term-kiro-tour.mp4
Set Shell "bash"
Set FontFamily "DejaVu Sans Mono"
Set FontSize 30
Set Width 1920
Set Height 1080
Set Padding 60
Set Theme "Catppuccin Mocha"
Set TypingSpeed 25ms
Set Framerate 30
Hide
Type `cd /home/bluebrabbit/development/project-reanimate && export PS1='$ ' && clear`
Enter
Sleep 500ms
Show
Type "ls .kiro/specs .kiro/steering .kiro/hooks"
Enter
Sleep 4.5s
Type "clear"
Enter
Type `grep -n 'MUST NEVER' .kiro/steering/security.md | cut -c1-200`
Enter
Sleep 4s
Type "clear"
Enter
Type `grep -h 'node scripts' .kiro/hooks/*.json`
Enter
Sleep 3.5s
Type "clear"
Enter
Type "ls .kiro/agents && kiro-cli --version"
Enter
Sleep 4s
Type `grep '^| Critical' docs/competition/audits/security-review-2026-12-03.md | cut -c1-118`
Enter
Sleep 5s
