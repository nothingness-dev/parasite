const assert = require("node:assert/strict");
const fs = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const test = require("node:test");

const oneDay = 24 * 60 * 60 * 1000;
const truncated = '{"rooms":';
const encode = snapshot => JSON.stringify(snapshot, null, 2) + "\n";

function snapshot(roomId, savedAt = Date.now()) {
  const player = { id: "host", name: "Recovery Host", roomId, currentRoom: "Lab", isAlive: true };
  return {
    version: 1,
    savedAt,
    rooms: {
      [roomId]: {
        phase: "lobby", hostId: player.id, settings: { mapId: "station_core" },
        roomPlayers: { [player.id]: player },
      },
    },
    players: { [player.id]: player },
  };
}

test("Startup save recovery", async suite => {
  const directory = fs.mkdtempSync(join(tmpdir(), "parasite-save-recovery-test-"));
  const primary = join(directory, "game_state.json");
  const temporary = primary + ".tmp";
  const stagedReplacement = primary + ".next.tmp";
  const previousDirectory = process.env.PARASITE_DATA_DIR;
  process.env.PARASITE_DATA_DIR = directory;
  const PersistenceManager = require("./server/PersistenceManager");

  function putFiles(mainContents, temporaryContents) {
    if (mainContents === undefined) fs.rmSync(primary, { force: true });
    else fs.writeFileSync(primary, mainContents);
    fs.writeFileSync(temporary, temporaryContents);
  }

  function assertPromotion(expected) {
    assert.equal(fs.readFileSync(primary, "utf8"), encode(expected));
    assert.equal(fs.existsSync(temporary), false);
  }

  const committed = snapshot("COMMIT", Date.now() - 10000);
  const recovery = snapshot("RESCUE");
  const expired = snapshot("EXPIRE", Date.now() - oneDay - 1000);

  try {
    await suite.test("prefers the committed primary over a newer temporary snapshot", () => {
      putFiles(encode(committed), encode(recovery));
      assert.deepEqual(new PersistenceManager().load(), committed);
      assert.equal(fs.readFileSync(primary, "utf8"), encode(committed));
      assert.equal(fs.readFileSync(temporary, "utf8"), encode(recovery));
    });

    await suite.test("honors a committed empty room list with legacy metadata omitted", () => {
      const empty = { rooms: {} };
      putFiles(encode(empty), encode(recovery));
      assert.deepEqual(new PersistenceManager().load(), empty);
    });

    await suite.test("promotes a legacy temporary save when the primary is missing", () => {
      const legacy = { rooms: recovery.rooms };
      putFiles(undefined, encode(legacy));
      assert.deepEqual(new PersistenceManager().loadForWorkers(2)[0].rooms, legacy.rooms);
      assertPromotion(legacy);
    });

    for (const [reason, contents] of [
      ["truncated", truncated],
      ["structurally invalid", encode({ rooms: { COMMIT: null } })],
      ["expired", encode(expired)],
    ]) {
      await suite.test(`promotes the temporary snapshot when the primary is ${reason}`, () => {
        putFiles(contents, encode(recovery));
        assert.deepEqual(new PersistenceManager().load(), recovery);
        assertPromotion(recovery);
      });
    }

    await suite.test("recovers from an unreadable primary", () => {
      putFiles(encode(committed), encode(recovery));
      const read = fs.readFileSync;
      fs.readFileSync = (file, ...args) => {
        if (file === primary) throw Object.assign(new Error("File locked"), { code: "EACCES" });
        return read(file, ...args);
      };
      try {
        assert.deepEqual(new PersistenceManager().load(), recovery);
      } finally {
        fs.readFileSync = read;
      }
      assertPromotion(recovery);
    });

    for (const [reason, contents] of [
      ["expired", encode(expired)],
      ["truncated", truncated],
      ["structurally invalid", encode({ rooms: [] })],
    ]) {
      await suite.test(`starts empty when the temporary snapshot is ${reason}`, () => {
        putFiles(truncated, contents);
        assert.deepEqual(new PersistenceManager().loadForWorkers(2), [null, null]);
        assert.equal(fs.readFileSync(primary, "utf8"), truncated);
        assert.equal(fs.readFileSync(temporary, "utf8"), contents);
      });
    }

    await suite.test("preserves the recovery copy while a newer primary save is blocked", { timeout: 4000 }, async () => {
      putFiles(truncated, encode(recovery));
      const latest = snapshot("LATEST");
      let blocked = true;
      let markLatestAttempt;
      const attemptedLatest = new Promise(resolve => { markLatestAttempt = resolve; });
      const rename = fs.renameSync;
      fs.renameSync = (source, target) => {
        if (blocked && target === primary) {
          if (source === stagedReplacement && JSON.parse(fs.readFileSync(source, "utf8")).rooms.LATEST) {
            markLatestAttempt();
          }
          throw Object.assign(new Error("File locked"), { code: "EBUSY" });
        }
        return rename(source, target);
      };

      try {
        const manager = new PersistenceManager();
        assert.deepEqual(manager.load(), recovery);
        assert.equal(fs.readFileSync(temporary, "utf8"), encode(recovery));

        let acknowledged = false;
        let primaryAtAcknowledgment;
        const confirmation = new Promise(resolve => manager.write(latest, saved => {
          acknowledged = true;
          if (saved) primaryAtAcknowledgment = fs.readFileSync(primary, "utf8");
          resolve(saved);
        }));
        await attemptedLatest;
        assert.equal(acknowledged, false);
        assert.equal(fs.readFileSync(primary, "utf8"), truncated);
        assert.equal(fs.readFileSync(temporary, "utf8"), encode(recovery));

        blocked = false;
        assert.equal(await confirmation, true);
        assert.deepEqual(JSON.parse(primaryAtAcknowledgment), latest);
        assert.equal(fs.existsSync(temporary), false);
        assert.equal(fs.existsSync(stagedReplacement), false);
        assert.deepEqual(new PersistenceManager().load(), latest);
      } finally {
        fs.renameSync = rename;
      }
    });
  } finally {
    if (previousDirectory === undefined) delete process.env.PARASITE_DATA_DIR;
    else process.env.PARASITE_DATA_DIR = previousDirectory;
    for (const file of [primary, temporary, stagedReplacement]) fs.rmSync(file, { force: true });
    fs.rmdirSync(directory);
  }
});
