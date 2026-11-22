export type GitSection =
  'setup' | 'start' | 'changes' | 'branches' | 'merge' | 'remote' | 'inspect' | 'undo' | 'stash' | 'tags';

export interface GitEntry {
  /** Stable snake_case id; the web UI looks its translated description up by it. */
  id: string;
  section: GitSection;
  command: string;
  /** English fallback of the translated description; at most 120 characters. */
  description: string;
}

const entry = (id: string, section: GitSection, command: string, description: string): GitEntry => ({
  id,
  section,
  command,
  description,
});

// Written from the git manual. Every command works with git 2.40 or later, which is why files are restored with
// `restore` and branches are changed with `switch`, not with the older overloaded `checkout`. A word in angle
// brackets is a part to fill in. Descriptions hold no brace, which a message would read as a placeholder.
export const GIT_CHEAT_SHEET: readonly GitEntry[] = [
  entry(
    'setup_name',
    'setup',
    'git config --global user.name "Your Name"',
    'Set the name that is recorded in your commits.',
  ),
  entry(
    'setup_email',
    'setup',
    'git config --global user.email "you@example.com"',
    'Set the email address that is recorded in your commits.',
  ),
  entry(
    'setup_list',
    'setup',
    'git config --list --show-origin',
    'Show every setting in effect and the file it comes from.',
  ),
  entry(
    'setup_alias',
    'setup',
    'git config --global alias.st "status -sb"',
    'Define a shortcut: git st then runs git status -sb.',
  ),

  entry('start_init', 'start', 'git init', 'Turn the current folder into a new repository.'),
  entry(
    'start_clone',
    'start',
    'git clone <url>',
    'Copy a remote repository, with its whole history, into a new folder.',
  ),
  entry(
    'start_clone_shallow',
    'start',
    'git clone --depth 1 <url>',
    'Copy only the latest commit: faster and smaller, but without history.',
  ),
  entry(
    'start_clone_submodules',
    'start',
    'git clone --recurse-submodules <url>',
    'Copy a repository together with its submodules.',
  ),

  entry(
    'changes_status',
    'changes',
    'git status -sb',
    'Show the branch and which files are changed, staged or untracked, in short form.',
  ),
  entry(
    'changes_add',
    'changes',
    'git add <file>',
    'Stage a file, so that its current state goes into the next commit.',
  ),
  entry(
    'changes_add_patch',
    'changes',
    'git add -p',
    'Go through your changes piece by piece and choose which ones to stage.',
  ),
  entry(
    'changes_commit',
    'changes',
    'git commit -m "message"',
    'Record the staged changes as a commit with the given message.',
  ),
  entry(
    'changes_commit_all',
    'changes',
    'git commit -am "message"',
    'Stage every change to tracked files and commit them in one step.',
  ),
  entry(
    'changes_amend',
    'changes',
    'git commit --amend',
    'Replace the last commit, to add staged changes to it or to reword its message.',
  ),
  entry('changes_rm', 'changes', 'git rm <file>', 'Delete a file from the folder and stage the removal.'),
  entry('changes_mv', 'changes', 'git mv <old> <new>', 'Rename or move a file and stage the change.'),

  entry(
    'branches_list',
    'branches',
    'git branch -vv',
    'List the local branches with their last commit and the branch they track.',
  ),
  entry(
    'branches_create',
    'branches',
    'git switch -c <name>',
    'Create a new branch at the current commit and switch to it.',
  ),
  entry('branches_switch', 'branches', 'git switch <name>', 'Switch to an existing branch.'),
  entry('branches_previous', 'branches', 'git switch -', 'Switch back to the branch you were on before.'),
  entry('branches_delete', 'branches', 'git branch -d <name>', 'Delete a branch whose commits are all merged.'),
  entry(
    'branches_delete_force',
    'branches',
    'git branch -D <name>',
    'Delete a branch even though it holds commits that are not merged.',
  ),

  entry('merge_merge', 'merge', 'git merge <branch>', 'Bring the commits of another branch into the current branch.'),
  entry(
    'merge_no_ff',
    'merge',
    'git merge --no-ff <branch>',
    'Merge and always create a merge commit, even when a fast-forward is possible.',
  ),
  entry(
    'merge_squash',
    'merge',
    'git merge --squash <branch>',
    'Stage the changes of a branch as one set, to commit them as a single commit.',
  ),
  entry(
    'merge_abort',
    'merge',
    'git merge --abort',
    'Give up a merge that stopped on conflicts and return to the state before it.',
  ),
  entry(
    'merge_rebase',
    'merge',
    'git rebase <branch>',
    'Replay your commits on top of another branch, for a linear history.',
  ),
  entry(
    'merge_rebase_interactive',
    'merge',
    'git rebase -i HEAD~3',
    'Reorder, combine, reword or drop the last three commits.',
  ),
  entry(
    'merge_cherry_pick',
    'merge',
    'git cherry-pick <commit>',
    'Copy one commit from another branch onto the current one.',
  ),

  entry('remote_list', 'remote', 'git remote -v', 'List the remote repositories and their addresses.'),
  entry('remote_add', 'remote', 'git remote add origin <url>', 'Register a remote repository under the name origin.'),
  entry(
    'remote_fetch',
    'remote',
    'git fetch --prune',
    'Download new commits, and forget remote branches that were deleted.',
  ),
  entry(
    'remote_pull',
    'remote',
    'git pull --rebase',
    'Fetch the upstream branch and replay your local commits on top of it.',
  ),
  entry(
    'remote_push',
    'remote',
    'git push -u origin <branch>',
    'Publish a branch and remember it as the upstream of the local one.',
  ),
  entry(
    'remote_force',
    'remote',
    'git push --force-with-lease',
    'Overwrite the remote branch, but only if nobody else has pushed to it since you fetched.',
  ),

  entry(
    'inspect_log',
    'inspect',
    'git log --oneline --graph --decorate',
    'Show the history as a compact graph, one line per commit.',
  ),
  entry('inspect_diff', 'inspect', 'git diff', 'Show the changes in your working folder that are not yet staged.'),
  entry('inspect_diff_staged', 'inspect', 'git diff --staged', 'Show the changes that are staged for the next commit.'),
  entry('inspect_show', 'inspect', 'git show <commit>', 'Show one commit with its message and its changes.'),
  entry(
    'inspect_blame',
    'inspect',
    'git blame <file>',
    'Show, for each line of a file, the commit and author that last changed it.',
  ),
  entry(
    'inspect_bisect',
    'inspect',
    'git bisect start',
    'Begin a binary search through the history for the commit that introduced a bug.',
  ),

  entry(
    'undo_restore',
    'undo',
    'git restore <file>',
    'Discard the unstaged changes in a file and return it to the staged or committed state.',
  ),
  entry(
    'undo_unstage',
    'undo',
    'git restore --staged <file>',
    'Take a file out of the staging area and keep its changes in the folder.',
  ),
  entry(
    'undo_revert',
    'undo',
    'git revert <commit>',
    'Add a new commit that cancels the changes of an earlier commit.',
  ),
  entry('undo_reset_soft', 'undo', 'git reset --soft HEAD~1', 'Undo the last commit and keep its changes staged.'),
  entry(
    'undo_reset_hard',
    'undo',
    'git reset --hard HEAD~1',
    'Undo the last commit and throw away its changes for good.',
  ),
  entry('undo_reflog', 'undo', 'git reflog', 'List where HEAD has been, to find a commit that seems lost.'),

  entry(
    'stash_push',
    'stash',
    'git stash push -m "message"',
    'Put the changes to tracked files aside under a name and clean the folder.',
  ),
  entry('stash_list', 'stash', 'git stash list', 'List the stashes, newest first.'),
  entry('stash_pop', 'stash', 'git stash pop', 'Apply the newest stash to the folder and remove it from the list.'),
  entry('stash_drop', 'stash', 'git stash drop <stash>', 'Delete one stash without applying it.'),

  entry('tags_list', 'tags', 'git tag', 'List the tags of the repository.'),
  entry(
    'tags_annotated',
    'tags',
    'git tag -a <name> -m "message"',
    'Create an annotated tag, which records the tagger, a date and a message.',
  ),
  entry('tags_push', 'tags', 'git push origin <name>', 'Publish one tag to the remote repository.'),
  entry('tags_delete', 'tags', 'git tag -d <name>', 'Delete a tag in your local repository.'),
  entry('tags_delete_remote', 'tags', 'git push origin --delete <name>', 'Delete a tag on the remote repository.'),
];
