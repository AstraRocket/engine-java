@echo off
rem Raise engine-java's version in package.json (double-clickable Windows wrapper).
rem Patch by default; pass minor or major for the other parts. Makes no git commit or tag.
cd /d "%~dp0"
node version.mjs %*
