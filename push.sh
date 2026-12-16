#!/bin/bash

[ ! -d ".git" ] && git init
[ -z "$(git config user.name)" ] && read -p "Git Name (default: oppoytron-eng): " n && git config user.name "${n:-oppoytron-eng}"
[ -z "$(git config user.email)" ] && read -p "Git Email (default: oppoytron@gmail.com): " e && git config user.email "${e:-oppoytron@gmail.com}"

remote=$(git remote get-url origin 2>/dev/null)
if [ -z "$remote" ]; then
    read -p "GitHub URL (HTTPS or SSH): " url
else
    read -p "Current: $remote | Enter to keep, or paste new URL: " new_url
    url=${new_url:-$remote}
fi

url=$(echo "$url" | sed -E 's|^https://github\.com/|git@github.com:|; s|(\.git)?$|.git|')

if [ -z "$remote" ]; then
    git remote add origin "$url"
else
    git remote set-url origin "$url"
fi

read -p "Branch (default: main): " branch
branch=${branch:-main}

read -p "Commit message (default: Update): " msg
msg=${msg:-"Update"}

git branch -M "$branch"
git add .
git commit -m "$msg"
git push -u origin "$branch"
