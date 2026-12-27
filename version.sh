#!/bin/bash
# Raise engine-java's version in package.json.
# Patch by default; pass minor or major for the other parts. Makes no git commit or tag.
cd "$(dirname "$0")" || exit 1
node version.mjs "$@"
