@echo off
rem Build the TeaVM engine into dist/ (double-clickable Windows wrapper).
rem Thin shim over build-engine.mjs; forwards any args (e.g. --js).
cd /d "%~dp0"
node build-engine.mjs %*
