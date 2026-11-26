"use babel";

import React, { startTransition, useCallback, useEffect, useRef, useState } from "react";
import CustomDropdownItem from "./dropdown";
import * as migemo from "jsmigemo";
import fs from "fs";
import { useModal } from "inkdrop";

/**
 * @typedef {Object} NoteOption
 * @property {string} key
 * @property {{note: string, book: string} | string} value
 * @property {string} text
 * @property {string} lowerText
 * @property {string} book
 * @property {string} [bookId]
 * @property {number} [updatedAt]
 * @property {string} status
 */

/**
 * 検索結果の行からノート本体を取り出す。
 * @param {import("@inkdropapp/types").NoteQueryResult} result
 */
const getNoteDocuments = (result) =>
  // ノート本体を含む行だけを抽出する。
  result.rows.flatMap((row) => ("doc" in row ? [row.doc] : []));

class DummyJsm {
  /**
   * 辞書を使わない検索用に、検索文字列をそのまま返す。
   * @param {string} q
   */
  query = (q) => q;
}

/*
 * ノートの検索候補、キーボード操作、選択処理を備えたダイアログを描画する。
 */
const NarrowNoteDialog = () => {
  const Dialog = /** @type {import("@inkdropapp/types").Dialog} */ (
    inkdrop.components.getComponentClass("Dialog")
  );

  const modal_ = useModal();
  const inputRef_ = useRef(null);
  const activeItemRef_ = useRef(null);
  const isClosingRef_ = useRef(false);
  const openRef_ = useRef(null);
  const [options_, setOptions] = useState(/** @type {NoteOption[]} */ ([]));
  const [allNotes_, setAllNotes] = useState(/** @type {NoteOption[]} */ ([]));
  const [lastCreatedNoteId_, setLastCreatedNoteId] = useState("");
  const [mode_, setMode] = useState("");
  const [jsm_, setJsm] = useState(null);
  const [query_, setQuery] = useState("");
  const [debouncedQuery_, setDebouncedQuery] = useState("");
  const [activeIndex_, setActiveIndex] = useState(-1);
  const [filteredOptions_, setFilteredOptions] = useState(
    /** @type {NoteOption[]} */ ([])
  );

  /*
   * 選択中の候補が見える位置まで候補一覧をスクロールする。
   */
  const ensureActiveItemVisible = () => {
    if (
      activeItemRef_.current != null &&
      typeof activeItemRef_.current.scrollIntoView === "function"
    ) {
      activeItemRef_.current.scrollIntoView({ block: "nearest" });
    }
  };

  /*
   * 検索状態と辞書を準備し、指定した検索範囲でダイアログを開く。
   */
  const open = (mode) => {
    setMode(mode);
    setQuery("");
    setDebouncedQuery("");
    setActiveIndex(-1);
    isClosingRef_.current = false;

    if (jsm_ == null) {
      const dictPath = inkdrop.config.get("narrow-note.migemoDictPath");
      if (dictPath != "" && fs.existsSync(dictPath)) {
        try {
          const buf = fs.readFileSync(dictPath);
          const dict = new migemo.CompactDictionary(buf.buffer);
          const jsm = new migemo.Migemo();
          jsm.setDict(dict);
          setJsm(jsm);
        } catch (error) {
          console.error("Failed to read migemo dictionary:", error);
          setJsm(new DummyJsm());
        }
      } else {
        setJsm(new DummyJsm());
      }
    }

    buildNotes(mode);

    const editor = document.querySelector(".editor");
    const height = editor?.clientHeight ?? window.innerHeight;
    document.documentElement.style.setProperty(
      "--narrow-note-menu-height",
      (height - 200).toString(10) + "px"
    );
    modal_.show();
  };

  /*
   * ノートブックの識別子から名前を引ける対応表を作る。
   */
  const buildBookMap = () => {
    const books = inkdrop.store.getState().books.all;

    const bookMap = {};
    // 各ノートブックの名前を識別子に対応付ける。
    books.forEach((notebook) => {
      bookMap[notebook._id] = notebook.name;
    });

    return bookMap;
  };

  /*
   * サイドバー、検索条件、編集中ノートの順に現在のノートブックを特定する。
   */
  const getCurrentBookId = () => {
    const state = inkdrop.store.getState();
    return (
      state.sidebar?.workspace?.bookId ||
      state.queryContext?.bookId ||
      state.editingNote?.bookId ||
      ""
    );
  };

  /*
   * 初期表示候補を取得し、新規ノートがある場合などに検索用キャッシュを構築する。
   */
  const buildNotes = async (mode) => {
    const bookMap = buildBookMap();
    const db = inkdrop.localDB;
    const currentBookId = getCurrentBookId();

    const count = inkdrop.config.get("narrow-note.defaultDisplayNumber");
    /** @type {import("@inkdropapp/types").NoteQueryOptions} */
    const params = {
      limit: count,
      sort: [{ updatedAt: "desc" }],
      pinnedFirst: false,
    };

    // ダイアログの初期表示用に、更新日時が新しい順で取得したノート
    let initialNotes = [];
    if (mode == "book") {
      initialNotes = getNoteDocuments(
        await db.notes.findInBook(currentBookId, params)
      );
    } else {
      initialNotes = getNoteDocuments(await db.notes.all(params));
    }

    setOptions(
      // 初期表示するノートを検索候補の形式に変換する。
      initialNotes.map(({ _id, title, bookId, updatedAt, status }) => {
        const text = title === "" ? "[Untitled Note]" : title;
        return {
          key: _id,
          value: { note: _id, book: bookId },
          text,
          lowerText: text.toLowerCase(),
          book: bookMap[bookId],
          bookId,
          updatedAt,
          status,
        };
      })
    );

    const latest = getNoteDocuments(
      await db.notes.all({
        sort: [{ createdAt: "desc" }],
        limit: 1,
        pinnedFirst: false,
      })
    )[0];

    if (latest != null && lastCreatedNoteId_ == latest._id) {
      return;
    }
    if (latest != null) {
      setLastCreatedNoteId(latest._id);
    }

    const limit = inkdrop.config.get("narrow-note.limit");
    const notes = await db.notes.all({
      limit,
      sort: [{ updatedAt: "desc" }],
      pinnedFirst: false,
    });
    const completes = await db.notes.findWithStatus("completed", {
      limit,
      sort: [{ createdAt: "desc" }],
      pinnedFirst: false,
    });

    // 更新日時を比較可能な文字列にそろえる。
    const getUpdatedAtForSort = ({ updatedAt }) => {
      if (!updatedAt) return "";
      if (typeof updatedAt === "string") return updatedAt;
      if (typeof updatedAt.toISOString === "function") {
        return updatedAt.toISOString();
      }
      return String(updatedAt);
    };

    const all = getNoteDocuments(notes)
      .concat(getNoteDocuments(completes))
      // 通常ノートと完了済みノートを更新日時の降順に並べる。
      .sort((a, b) =>
        getUpdatedAtForSort(b).localeCompare(getUpdatedAtForSort(a))
      );
    /**
     * キャッシュするノートを検索候補の形式に変換する。
     * @type {NoteOption[]}
     */
    const options = all.map(({ _id, title, bookId, updatedAt, status }) => {
      const text = title === "" ? "[Untitled Note]" : title;
      return {
        key: _id,
        value: { note: _id, book: bookId },
        text,
        lowerText: text.toLowerCase(),
        book: bookMap[bookId],
        bookId,
        updatedAt,
        status,
      };
    });
    options.push({
      key: "narrow-note:cmd.rebuild",
      value: "narrow-note:cmd.rebuild",
      text: "🔧 cmd.rebuild",
      lowerText: "🔧 cmd.rebuild".toLowerCase(),
      book: "narrow-note",
      status: "none",
    });
    setAllNotes(options);
  };

  /*
   * 検索範囲と空白区切りの検索語に一致する候補を抽出する。
   */
  const buildFilteredOptions = () => {
    if (debouncedQuery_.length < 2) {
      return options_;
    }

    const currentBookId = getCurrentBookId();
    const normalizedQuery = debouncedQuery_.toLowerCase();
    const queries = normalizedQuery.split(" ").filter(Boolean);
    const jsm = jsm_ ?? new DummyJsm();
    // 各検索語を Migemo で展開して正規表現に変換する。
    const regexes = queries.map((query) => new RegExp(jsm.query(query)));

    // ノートブックの条件とすべての検索語を満たす候補だけを残す。
    return allNotes_.filter((option) => {
      if (mode_ == "book" && option.bookId != currentBookId) {
        return false;
      }

      const text = option.lowerText ?? option.text.toLowerCase();
      // タイトルが各検索語の正規表現に一致するかを判定する。
      return regexes.every((regex) => regex.test(text));
    });
  };

  /*
   * 対象要素と引数の省略値を補い、コマンドを実行する。
   */
  const invoke = (cmd, param, ele) => {
    if (ele == null) {
      ele = document.body;
    }
    if (param == null) {
      param = {};
    }
    inkdrop.commands.dispatch(ele, cmd, param);
  };

  const dismiss = useCallback(() => {
    if (isClosingRef_.current) {
      return false;
    }

    isClosingRef_.current = true;
    modal_.close();
    return true;
  }, [modal_.close]);

  const close = () => {
    if (dismiss()) {
      invoke("editor:focus");
    }
  };

  /** @param {React.FocusEvent<HTMLDivElement>} event */
  const handleBlur = (event) => {
    if (event.currentTarget.contains(event.relatedTarget)) {
      return;
    }

    dismiss();
  };

  /**
   * 選択したノートを開くか、次回表示時のキャッシュ再構築を予約する。
   * @param {NoteOption} option
   */
  const selectOption = (option) => {
    if (option == null || isClosingRef_.current) {
      return;
    }

    close();

    if (typeof option.value === "string") {
      setLastCreatedNoteId("");
      return;
    }

    const noteId = option.value.note;
    // ダイアログが閉じた後に選択したノートを開く。
    setTimeout(() => {
      inkdrop.commands.dispatch(document.body, "core:open-note", {
        noteId,
        selectInNoteListBar: true,
      });
      // ノートを開いた後にエディターへフォーカスを移す。
      setTimeout(() => {
        inkdrop.commands.dispatch(document.body, "editor:focus");
      }, 100);
    }, 100);
  };

  openRef_.current = open;

  /*
   * キー入力に応じて検索文字列、候補選択、ダイアログの開閉を操作する。
   */
  const handleKeyDown = (ev) => {
    const { key, code, ctrlKey, nativeEvent } = ev;
    const keyCode = nativeEvent?.keyCode;
    const isCtrlN =
      ctrlKey &&
      (key === "n" || key === "N" || code === "KeyN" || keyCode === 78);
    const isCtrlP =
      ctrlKey &&
      (key === "p" || key === "P" || code === "KeyP" || keyCode === 80);

    if (key === "Escape") {
      ev.preventDefault();
      close();
      return;
    }

    if (key === " ") {
      ev.stopPropagation();
      return;
    }

    if (ctrlKey && key === "w") {
      ev.preventDefault();
      setQuery("");
      return;
    }

    if (ctrlKey && key === "h") {
      ev.preventDefault();
      // 検索文字列の末尾を一文字削除する。
      setQuery((current) => current.slice(0, -1));
      return;
    }

    if (key === "ArrowDown" || isCtrlN) {
      ev.preventDefault();
      ev.stopPropagation();
      // 次の候補へ移動し、一覧の末尾で止める。
      setActiveIndex((current) => {
        if (filteredOptions_.length === 0) {
          return -1;
        }
        return Math.min(current + 1, filteredOptions_.length - 1);
      });
      return;
    }

    if (key === "ArrowUp" || isCtrlP) {
      ev.preventDefault();
      ev.stopPropagation();
      // 前の候補へ移動し、未選択の場合は先頭を選ぶ。
      setActiveIndex((current) => {
        if (filteredOptions_.length === 0) {
          return -1;
        }
        if (current < 0) {
          return 0;
        }
        return Math.max(current - 1, 0);
      });
      return;
    }

    if (key === "Enter") {
      ev.preventDefault();
      selectOption(filteredOptions_[activeIndex_]);
    }
  };

  /*
   * ダイアログを開くコマンドを登録し、解除処理を返す。
   */
  useEffect(() => {
    const sub = inkdrop.commands.add(document.body, {
      // 全ノートを対象にダイアログを開く。
      "narrow-note:open": () => openRef_.current?.("all"),
      // 現在のノートブックを対象にダイアログを開く。
      "narrow-note:openOnlyInBook": () => openRef_.current?.("book"),
    });
    // コンポーネントの破棄時にコマンド登録を解除する。
    return () => sub.dispose();
  }, []);

  useEffect(() => {
    if (!modal_.state.visible) {
      return;
    }

    window.addEventListener("blur", dismiss);
    return () => window.removeEventListener("blur", dismiss);
  }, [modal_.state.visible, dismiss]);

  /*
   * ダイアログの表示後に検索欄へフォーカスを移す。
   */
  useEffect(() => {
    if (!modal_.state.visible) {
      return;
    }

    // 表示処理の完了を待って検索欄へフォーカスを移す。
    const timeoutId = setTimeout(() => {
      if (inputRef_.current != null) {
        inputRef_.current.focus();
      }
    }, 100);

    // 条件の変更時やコンポーネントの破棄時に予約した処理を取り消す。
    return () => clearTimeout(timeoutId);
  }, [modal_.state.visible]);

  /*
   * 検索入力の変化が落ち着いてから検索語を反映する。
   */
  useEffect(() => {
    if (!modal_.state.visible) {
      return;
    }

    // 入力から一定時間後に検索に使う文字列を更新する。
    const timeoutId = setTimeout(() => {
      setDebouncedQuery(query_);
    }, 150);

    // 条件の変更時やコンポーネントの破棄時に予約した処理を取り消す。
    return () => clearTimeout(timeoutId);
  }, [modal_.state.visible, query_]);

  /*
   * 検索条件の変更を候補一覧に反映する。
   */
  useEffect(() => {
    if (!modal_.state.visible) {
      return;
    }

    // 候補の更新を入力操作の応答性を保ちながら適用する。
    startTransition(() => {
      setFilteredOptions(buildFilteredOptions());
    });
  }, [modal_.state.visible, debouncedQuery_, options_, allNotes_, mode_, jsm_]);

  /*
   * 候補数の変化に合わせて選択位置を一覧の範囲内に収める。
   */
  useEffect(() => {
    if (!modal_.state.visible) {
      return;
    }

    if (filteredOptions_.length === 0) {
      setActiveIndex(-1);
      return;
    }

    // 未選択なら先頭を選び、選択位置が末尾を超えた場合は補正する。
    setActiveIndex((current) => {
      if (current < 0) {
        return 0;
      }
      return Math.min(current, filteredOptions_.length - 1);
    });
  }, [modal_.state.visible, filteredOptions_]);

  /*
   * 選択位置が変わったら選択中の候補を表示領域に収める。
   */
  useEffect(() => {
    if (!modal_.state.visible || activeIndex_ < 0) {
      return;
    }

    const timeoutId = setTimeout(ensureActiveItemVisible, 0);
    // 条件の変更時やコンポーネントの破棄時に予約した処理を取り消す。
    return () => clearTimeout(timeoutId);
  }, [modal_.state.visible, activeIndex_, filteredOptions_]);

  return (
    <Dialog
      {...modal_.state}
      onBackdropClick={close}
      className="narrow-note-dialog"
    >
      <Dialog.Content>
        <div className="narrow-note-dropdown" onBlur={handleBlur}>
          <input
            ref={inputRef_}
            className="narrow-note-search-input native-key-bindings"
            type="text"
            value={query_}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Select Note"
            spellCheck="false"
          />
          <div className="narrow-note-menu" role="listbox">
            {filteredOptions_.length > 0 ? (
              /*
               * 検索候補を選択状態とマウス操作を備えた行として描画する。
               */
              filteredOptions_.map((option, index) => (
                <div
                  key={option.key}
                  ref={index === activeIndex_ ? activeItemRef_ : null}
                  className={
                    index === activeIndex_
                      ? "narrow-note-item active"
                      : "narrow-note-item"
                  }
                  role="option"
                  aria-selected={index === activeIndex_}
                  onMouseDown={
                    // マウス操作で検索欄からフォーカスが外れるのを防ぐ。
                    (event) => event.preventDefault()
                  }
                  onClick={
                    // クリックした候補を選択する。
                    () => selectOption(option)
                  }
                >
                  <CustomDropdownItem
                    text={option.text}
                    book={option.book}
                    status={option.status}
                  />
                </div>
              ))
            ) : (
              <div className="narrow-note-empty">No notes found</div>
            )}
          </div>
        </div>
      </Dialog.Content>
    </Dialog>
  );
};

export default NarrowNoteDialog;
