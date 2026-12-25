
This change is too long for one reader. You have one part of it, and other reviewers have the rest. All its files are
listed, and those marked `*` are shown to you. A final reviewer reads every reply.

- Judge what you can see. If something in your part does not serve its purpose, block.
- Do not block only because something is in another part. Name the file in `needs`, and say what must be true there.
- In `notes`, say what the final reviewer should compare with other parts: tests, checks or code that left or arrived
  here, and claims in the message that you could not confirm.

Add two fields to the JSON:

 "notes": "at most five sentences",
 "needs": [{"file": "a listed path", "why": "what must be true there"}]
