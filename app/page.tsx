"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { normalizeCategoryList, splitCategoryValue } from "@/lib/categories";

type InventoryItem = {
  id: string;
  name: string;
  category: string | null;
  categories?: string[] | null;
  quantity: number;
  unit: string | null;
  room: string | null;
  location_detail: string | null;
  note: string | null;
  aliases: string[] | null;
  raw_input?: string | null;
  created_at: string;
  updated_at?: string;
};

type InventoryListResponse = {
  items?: InventoryItem[];
  total?: number;
  shown?: number;
  limit?: number;
  error?: string;
};

type MetadataResponse = {
  writable?: boolean;
  categories?: string[];
  rooms?: string[];
  locations?: Array<{
    room: string;
    name: string;
  }>;
  diagnostics?: string[];
  error?: string;
};

type EditForm = {
  name: string;
  quantity: string;
  room: string;
  location_detail: string;
  note: string;
  categories: string[];
};

type ActionResponse =
  | {
      mode: "save";
      message: string;
      saved?: InventoryItem[];
      parsed?: unknown;
    }
  | {
      mode: "query";
      message: string;
      item?: InventoryItem | null;
      parsed?: unknown;
    };

async function readApiResponse<T>(response: Response): Promise<T> {
  const text = await response.text();

  if (!text) {
    return {} as T;
  }

  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`接口返回了非 JSON 内容，状态码 ${response.status}。请重启 dev 服务后重试。`);
  }
}

function normalizeCategories(item: InventoryItem) {
  return normalizeCategoryList(
    Array.isArray(item.categories) && item.categories.length > 0
      ? item.categories
      : splitCategoryValue(item.category),
  );
}

function toEditForm(item: InventoryItem): EditForm {
  return {
    name: item.name,
    quantity: String(item.quantity),
    room: item.room ?? "",
    location_detail: item.location_detail ?? "",
    note: item.note ?? "",
    categories: normalizeCategories(item),
  };
}

export default function HomePage() {
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [result, setResult] = useState<ActionResponse | null>(null);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [metadata, setMetadata] = useState<Required<Omit<MetadataResponse, "error">>>({
    writable: false,
    categories: [],
    rooms: [],
    locations: [],
    diagnostics: [],
  });
  const [listMeta, setListMeta] = useState({ total: 0, shown: 0, limit: 50 });
  const [loading, setLoading] = useState<
    | "save"
    | "query"
    | "voice"
    | "table"
    | "edit"
    | "delete"
    | "undo"
    | "export"
    | "metadata"
    | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [editTarget, setEditTarget] = useState<InventoryItem | null>(null);
  const [editForm, setEditForm] = useState<EditForm | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const [isRecording, setIsRecording] = useState(false);
  const [newCategory, setNewCategory] = useState("");
  const [newRoom, setNewRoom] = useState("");
  const [selectedRoomForLocation, setSelectedRoomForLocation] = useState("");
  const [newLocation, setNewLocation] = useState("");
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [metadataWarning, setMetadataWarning] = useState<string | null>(null);
  const [metadataError, setMetadataError] = useState<string | null>(null);

  useEffect(() => {
    void loadItems("");
    void loadMetadata();
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadItems(search);
    }, 300);

    return () => window.clearTimeout(timer);
  }, [search]);

  const locationOptions = useMemo(() => {
    const room = selectedRoomForLocation || editForm?.room || "";
    if (!room) {
      return [];
    }

    return metadata.locations
      .filter((location) => location.room === room)
      .map((location) => location.name)
      .sort((a, b) => a.localeCompare(b, "zh-CN"));
  }, [metadata.locations, selectedRoomForLocation, editForm?.room]);

  async function loadItems(keyword: string) {
    setLoading((current) => current ?? "table");

    try {
      const query = keyword ? `?q=${encodeURIComponent(keyword)}` : "";
      const response = await fetch(`/api/items${query}`, { cache: "no-store" });
      const data = await readApiResponse<InventoryListResponse>(response);

      if (!response.ok) {
        throw new Error(data.error ?? "读取库存失败");
      }

      const nextItems = data.items ?? [];
      setItems(nextItems);
      setListMeta({
        total: data.total ?? nextItems.length,
        shown: data.shown ?? nextItems.length,
        limit: data.limit ?? 50,
      });
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "读取库存失败");
    } finally {
      setLoading((current) => (current === "table" ? null : current));
    }
  }

  async function loadMetadata() {
    try {
      const response = await fetch("/api/metadata", { cache: "no-store" });
      const data = await readApiResponse<MetadataResponse>(response);

      if (!response.ok) {
        throw new Error(data.error ?? "读取分类和位置失败");
      }

      const nextRooms = data.rooms ?? [];
      setMetadata({
        writable: data.writable ?? false,
        categories: data.categories ?? [],
        rooms: nextRooms,
        locations: data.locations ?? [],
        diagnostics: data.diagnostics ?? [],
      });
      setMetadataWarning(
        data.writable
          ? null
          : data.diagnostics && data.diagnostics.length > 0
            ? `当前连接的 Supabase 项目里缺少元数据表，暂时无法新增、修改或删除。${data.diagnostics.join("；")}`
            : "元数据管理表可能未就绪。请确认执行的是当前 schema.sql，且已创建 inventory_categories、inventory_rooms、inventory_locations。",
      );
      setMetadataError(null);
      setSelectedRoomForLocation((current) =>
        current && nextRooms.includes(current) ? current : (nextRooms[0] ?? ""),
      );
    } catch (requestError) {
      const message = requestError instanceof Error ? requestError.message : "读取分类和位置失败";
      setMetadataError(message);
      setError(message);
    }
  }

  async function handleSave() {
    setLoading("save");
    setError(null);

    try {
      const response = await fetch("/api/parse", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ text: input }),
      });

      const data = await readApiResponse<ActionResponse & { error?: string }>(response);

      if (!response.ok) {
        throw new Error(data.error ?? "保存失败");
      }

      setResult(data);
      await loadItems(search);
      await loadMetadata();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "保存失败");
    } finally {
      setLoading(null);
    }
  }

  async function handleExport() {
    setLoading("export");
    setError(null);

    try {
      const query = search.trim() ? `?q=${encodeURIComponent(search.trim())}` : "";
      const response = await fetch(`/api/items/export${query}`, {
        cache: "no-store",
      });

      if (!response.ok) {
        const message = await response.text();
        throw new Error(message || "导出失败");
      }

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = search.trim() ? "inventory-search-results.xlsx" : "inventory-items.xlsx";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "导出失败");
    } finally {
      setLoading(null);
    }
  }

  async function handleUndoLastInput() {
    setLoading("undo");
    setError(null);

    try {
      const response = await fetch("/api/items/undo", {
        method: "POST",
      });

      const data = await readApiResponse<{
        success?: boolean;
        deletedCount?: number;
        rawInput?: string;
        error?: string;
      }>(response);

      if (!response.ok || !data.success) {
        throw new Error(data.error ?? "撤销本次输入失败");
      }

      setResult({
        mode: "save",
        message: `已撤销最近一次输入，删除了 ${data.deletedCount ?? 0} 条记录。`,
      });
      await loadItems(search);
      await loadMetadata();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "撤销本次输入失败");
    } finally {
      setLoading(null);
    }
  }

  async function handleQuery() {
    setLoading("query");
    setError(null);

    try {
      const response = await fetch("/api/query", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ text: input }),
      });

      const data = await readApiResponse<ActionResponse & { error?: string }>(response);

      if (!response.ok) {
        throw new Error(data.error ?? "查询失败");
      }

      setResult(data);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "查询失败");
    } finally {
      setLoading(null);
    }
  }

  async function startRecording() {
    setError(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream, { mimeType: "audio/webm" });
      chunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        const blob = new Blob(chunksRef.current, { type: "audio/webm" });
        const formData = new FormData();
        formData.append("audio", blob, "recording.webm");

        setLoading("voice");

        try {
          const response = await fetch("/api/transcribe", {
            method: "POST",
            body: formData,
          });

          const data = await readApiResponse<{ text?: string; error?: string }>(response);

          if (!response.ok || !data.text) {
            throw new Error(data.error ?? "语音转文字失败");
          }

          setInput(data.text);
        } catch (requestError) {
          setError(requestError instanceof Error ? requestError.message : "语音转文字失败");
        } finally {
          setLoading(null);
          stream.getTracks().forEach((track) => track.stop());
        }
      };

      recorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch {
      setError("无法访问麦克风，请检查浏览器权限");
    }
  }

  function stopRecording() {
    recorderRef.current?.stop();
    setIsRecording(false);
  }

  function openEditor(item: InventoryItem) {
    setEditTarget(item);
    setEditForm(toEditForm(item));
    setError(null);
  }

  function closeEditor() {
    setEditTarget(null);
    setEditForm(null);
  }

  function updateEditField(field: keyof EditForm, value: string | string[]) {
    setEditForm((current) => (current ? { ...current, [field]: value } : current));
  }

  function syncRoomForEdit(value: string) {
    updateEditField("room", value);

    const locations = metadata.locations
      .filter((location) => location.room === value)
      .map((location) => location.name);

    if (editForm && editForm.location_detail && !locations.includes(editForm.location_detail)) {
      updateEditField("location_detail", "");
    }
  }

  function toggleCategory(value: string) {
    if (!editForm) {
      return;
    }

    if (editForm.categories.includes(value)) {
      updateEditField(
        "categories",
        editForm.categories.filter((category) => category !== value),
      );
      return;
    }

    updateEditField("categories", [...editForm.categories, value]);
  }

  async function handleEditSave() {
    if (!editTarget || !editForm) {
      return;
    }

    const quantity = Number(editForm.quantity);
    if (!Number.isInteger(quantity) || quantity <= 0) {
      setError("数量必须是大于 0 的整数");
      return;
    }

    if (!editForm.name.trim()) {
      setError("物品名称不能为空");
      return;
    }

    setLoading("edit");
    setError(null);

    try {
      const response = await fetch(`/api/items/${editTarget.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: editForm.name.trim(),
          quantity,
          room: editForm.room.trim() || null,
          location_detail: editForm.location_detail.trim() || null,
          note: editForm.note.trim() || null,
          categories: editForm.categories,
        }),
      });

      const data = await readApiResponse<{ item?: InventoryItem; error?: string }>(response);
      if (!response.ok || !data.item) {
        throw new Error(data.error ?? "更新物品失败");
      }
      const updatedItem = data.item;

      setItems((current) =>
        current.map((item) => (item.id === updatedItem.id ? updatedItem : item)),
      );
      await loadMetadata();
      closeEditor();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "更新物品失败");
    } finally {
      setLoading(null);
    }
  }

  async function handleDelete(item: InventoryItem) {
    const confirmed = window.confirm(`确认删除“${item.name}”这条记录吗？`);
    if (!confirmed) {
      return;
    }

    setLoading("delete");
    setError(null);

    try {
      const response = await fetch(`/api/items/${item.id}`, {
        method: "DELETE",
      });

      const data = await readApiResponse<{ success?: boolean; error?: string }>(response);
      if (!response.ok || !data.success) {
        throw new Error(data.error ?? "删除物品失败");
      }

      setItems((current) => current.filter((currentItem) => currentItem.id !== item.id));
      if (editTarget?.id === item.id) {
        closeEditor();
      }
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "删除物品失败");
    } finally {
      setLoading(null);
    }
  }

  async function mutateMetadata(
    method: "POST" | "PATCH" | "DELETE",
    body: Record<string, string>,
    successMessage: string,
  ) {
    setLoading("metadata");
    setError(null);
    setMetadataError(null);

    try {
      const response = await fetch("/api/metadata", {
        method,
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });

      const data = await readApiResponse<MetadataResponse & { success?: boolean; error?: string }>(response);
      if (!response.ok || data.success === false) {
        throw new Error(data.error ?? "更新失败");
      }

      setResult({ mode: "save", message: successMessage });
      await loadItems(search);
      await loadMetadata();
    } catch (requestError) {
      const message = requestError instanceof Error ? requestError.message : "更新失败";
      setMetadataError(message);
      setError(message);
    } finally {
      setLoading(null);
    }
  }

  async function handleAddMetadata(type: "category" | "room" | "location") {
    if (type === "category" && newCategory.trim()) {
      await mutateMetadata("POST", { type, name: newCategory.trim() }, `已新增分类“${newCategory.trim()}”。`);
      setNewCategory("");
    }

    if (type === "room" && newRoom.trim()) {
      await mutateMetadata("POST", { type, name: newRoom.trim() }, `已新增房间“${newRoom.trim()}”。`);
      setNewRoom("");
    }

    if (type === "location" && selectedRoomForLocation && newLocation.trim()) {
      await mutateMetadata(
        "POST",
        { type, room: selectedRoomForLocation, name: newLocation.trim() },
        `已在“${selectedRoomForLocation}”下新增位置“${newLocation.trim()}”。`,
      );
      setNewLocation("");
    }
  }

  async function handleRenameMetadata(
    type: "category" | "room" | "location",
    oldName: string,
    room?: string,
  ) {
    const nextName = window.prompt("请输入新的名称", oldName)?.trim();
    if (!nextName || nextName === oldName) {
      return;
    }

    await mutateMetadata(
      "PATCH",
      type === "location"
        ? { type, room: room ?? "", oldName, newName: nextName }
        : { type, oldName, newName: nextName },
      `已将“${oldName}”修改为“${nextName}”。`,
    );
  }

  async function handleDeleteMetadata(
    type: "category" | "room" | "location",
    name: string,
    room?: string,
  ) {
    const confirmed = window.confirm(`确认删除“${name}”吗？`);
    if (!confirmed) {
      return;
    }

    await mutateMetadata(
      "DELETE",
      type === "location" ? { type, room: room ?? "", name } : { type, name },
      `已删除“${name}”。`,
    );
  }

  return (
    <main className="page">
      <section className="hero">
        <h1>家庭物品清单</h1>
      </section>

      <section className="card composer single-column">
        <div>
          <label className="label" htmlFor="inventory-input">
            输入一句话
          </label>
          <textarea
            id="inventory-input"
            className="textarea"
            rows={5}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder={"输入：办公室桌面有一支黑笔、客厅有一个小米电视可以正常使用\n提问：小米电视在哪里？"}
          />
          <div className="actions">
            <button className="button primary" onClick={handleSave} disabled={loading !== null}>
              {loading === "save" ? "保存中..." : "解析并保存"}
            </button>
            <button className="button" onClick={handleQuery} disabled={loading !== null}>
              {loading === "query" ? "查询中..." : "查询位置"}
            </button>
            <button
              className="button"
              onClick={handleUndoLastInput}
              disabled={loading !== null}
            >
              {loading === "undo" ? "撤销中..." : "撤销本次输入"}
            </button>
            {!isRecording ? (
              <button className="button" onClick={startRecording} disabled={loading !== null}>
                {loading === "voice" ? "转写中..." : "开始录音"}
              </button>
            ) : (
              <button className="button danger" onClick={stopRecording}>
                结束录音
              </button>
            )}
          </div>
          {result ? (
            <div className="inline-result">
              <strong>本次结果</strong>
              <p>{result.message}</p>
            </div>
          ) : null}
          {error ? <p className="error">{error}</p> : null}
        </div>
      </section>

      <section className="card inventory-overview">
        <div className="section-head">
          <div>
            <p className="section-kicker">存储情况</p>
            <h2>现有物品库存表</h2>
          </div>
          <div className="toolbar">
            <input
              className="search-input"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="支持逗号分隔搜索，例如：洗手间，口红 或 办公室，桌面"
            />
            <button
              className="button primary"
              onClick={handleExport}
              disabled={loading !== null}
            >
              {loading === "export" ? "导出中..." : "下载 Excel"}
            </button>
          </div>
        </div>

        <p className="muted inventory-summary">
          {search.trim()
            ? `搜索命中 ${listMeta.total} 条，当前页面最多显示前 ${listMeta.limit} 条，结果优先按最近添加排序。`
            : `当前共 ${listMeta.total} 条记录，页面最多显示最近添加的 ${listMeta.limit} 条。`}
        </p>

        <div className="table-shell">
          <table className="inventory-table">
            <thead>
              <tr>
                <th>物品名称</th>
                <th>数量</th>
                <th>分类</th>
                <th>房间</th>
                <th>具体位置</th>
                <th>备注</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {items.length > 0 ? (
                items.map((item) => (
                  <tr key={item.id}>
                    <td>{item.name}</td>
                    <td>{item.quantity}</td>
                    <td>
                      {normalizeCategories(item).length > 0
                        ? normalizeCategories(item).join(" / ")
                        : "未分类"}
                    </td>
                    <td>{item.room ?? "未填写"}</td>
                    <td>{item.location_detail ?? "未填写"}</td>
                    <td>{item.note ?? "未填写"}</td>
                    <td>
                      <div className="row-actions">
                        <button className="button small" onClick={() => openEditor(item)}>
                          编辑
                        </button>
                        <button
                          className="button danger small"
                          onClick={() => handleDelete(item)}
                          disabled={loading === "delete"}
                        >
                          删除
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="empty-cell">
                    {loading === "table" ? "正在读取库存..." : "没有匹配到任何物品。"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card inventory-overview metadata-panel">
        <div className="section-head metadata-header">
          <div>
            <p className="section-kicker">基础数据</p>
            <h2>分类、房间与具体位置管理</h2>
          </div>
          <p className="muted metadata-subtitle">统一维护可选项，新增后会同步用于物品编辑。</p>
        </div>

        {metadataWarning ? <p className="error">{metadataWarning}</p> : null}
        {metadataError ? <p className="error">{metadataError}</p> : null}

        <div className="metadata-grid">
          <div className="metadata-card">
            <div className="mini-card-head">
              <h2>分类</h2>
              <span className="badge">{metadata.categories.length}</span>
            </div>
            <p className="muted metadata-note">集中查看、修改和删除全部分类。</p>
            <button
              className="button primary metadata-button"
              onClick={() => setShowCategoryModal(true)}
              disabled={loading === "metadata"}
            >
              管理分类
            </button>
          </div>

          <div className="metadata-card">
            <div className="mini-card-head">
              <h2>房间</h2>
              <span className="badge">{metadata.rooms.length}</span>
            </div>
            <div className="tag-input-row metadata-input-row">
              <input
                className="search-input"
                value={newRoom}
                onChange={(event) => setNewRoom(event.target.value)}
                placeholder="新增房间"
              />
              <button
                className="button primary"
                onClick={() => void handleAddMetadata("room")}
                disabled={loading === "metadata"}
              >
                新增
              </button>
            </div>
            <ul className="list compact-list metadata-list">
              {metadata.rooms.map((room) => (
                <li key={room}>
                  <strong>{room}</strong>
                  <div className="row-actions">
                    <button
                      className="button small"
                      onClick={() => void handleRenameMetadata("room", room)}
                      disabled={loading === "metadata"}
                    >
                      修改
                    </button>
                    <button
                      className="button danger small"
                      onClick={() => void handleDeleteMetadata("room", room)}
                      disabled={loading === "metadata"}
                    >
                      删除
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="metadata-card metadata-card-wide">
            <div className="mini-card-head">
              <h2>具体位置</h2>
              <span className="badge">{locationOptions.length}</span>
            </div>
            <div className="tag-input-row metadata-input-row">
              <select
                className="search-input"
                value={selectedRoomForLocation}
                onChange={(event) => setSelectedRoomForLocation(event.target.value)}
              >
                <option value="">先选择房间</option>
                {metadata.rooms.map((room) => (
                  <option key={room} value={room}>
                    {room}
                  </option>
                ))}
              </select>
              <input
                className="search-input"
                value={newLocation}
                onChange={(event) => setNewLocation(event.target.value)}
                placeholder="新增具体位置"
                disabled={!selectedRoomForLocation}
              />
              <button
                className="button primary"
                onClick={() => void handleAddMetadata("location")}
                disabled={loading === "metadata" || !selectedRoomForLocation}
              >
                新增
              </button>
            </div>
            <ul className="list compact-list metadata-list">
              {locationOptions.map((location) => (
                <li key={`${selectedRoomForLocation}-${location}`}>
                  <strong>{location}</strong>
                  <div className="row-actions">
                    <button
                      className="button small"
                      onClick={() =>
                        void handleRenameMetadata("location", location, selectedRoomForLocation)
                      }
                      disabled={loading === "metadata"}
                    >
                      修改
                    </button>
                    <button
                      className="button danger small"
                      onClick={() =>
                        void handleDeleteMetadata("location", location, selectedRoomForLocation)
                      }
                      disabled={loading === "metadata"}
                    >
                      删除
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {editTarget && editForm ? (
        <div className="modal-backdrop" onClick={closeEditor}>
          <div className="modal-card wide" onClick={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <div>
                <p className="section-kicker">编辑物品</p>
                <h2>{editTarget.name}</h2>
              </div>
              <button className="button" onClick={closeEditor}>
                关闭
              </button>
            </div>

            <div className="modal-body">
              <div className="form-grid">
                <label className="field">
                  <span>物品名称</span>
                  <input
                    className="search-input"
                    value={editForm.name}
                    onChange={(event) => updateEditField("name", event.target.value)}
                  />
                </label>

                <label className="field">
                  <span>数量</span>
                  <input
                    className="search-input"
                    value={editForm.quantity}
                    onChange={(event) => updateEditField("quantity", event.target.value)}
                    inputMode="numeric"
                  />
                </label>

                <label className="field field-span-2">
                  <span>分类</span>
                  <div className="tag-editor">
                    <div className="tag-list">
                      {editForm.categories.length > 0 ? (
                        editForm.categories.map((category) => (
                          <button
                            key={category}
                            type="button"
                            className="tag-chip active"
                            onClick={() => toggleCategory(category)}
                          >
                            {category} ×
                          </button>
                        ))
                      ) : (
                        <span className="muted">请从下方选择已有分类。</span>
                      )}
                    </div>

                    <div className="tag-options">
                      {metadata.categories.map((category) => {
                        const active = editForm.categories.includes(category);
                        return (
                          <button
                            key={category}
                            type="button"
                            className={`tag-chip ${active ? "active" : ""}`}
                            onClick={() => toggleCategory(category)}
                          >
                            {category}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </label>

                <label className="field">
                  <span>房间</span>
                  <select
                    className="search-input"
                    value={editForm.room}
                    onChange={(event) => syncRoomForEdit(event.target.value)}
                  >
                    <option value="">未填写</option>
                    {metadata.rooms.map((room) => (
                      <option key={room} value={room}>
                        {room}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="field">
                  <span>具体位置</span>
                  <select
                    className="search-input"
                    value={editForm.location_detail}
                    onChange={(event) => updateEditField("location_detail", event.target.value)}
                    disabled={!editForm.room}
                  >
                    <option value="">未填写</option>
                    {metadata.locations
                      .filter((location) => location.room === editForm.room)
                      .map((location) => (
                        <option key={`${location.room}-${location.name}`} value={location.name}>
                          {location.name}
                        </option>
                      ))}
                  </select>
                </label>

                <label className="field field-span-2">
                  <span>备注</span>
                  <textarea
                    className="textarea compact-textarea"
                    rows={4}
                    value={editForm.note}
                    onChange={(event) => updateEditField("note", event.target.value)}
                  />
                </label>
              </div>
            </div>

            <div className="modal-actions">
              <button className="button" onClick={closeEditor}>
                取消
              </button>
              <button
                className="button primary"
                onClick={handleEditSave}
                disabled={loading === "edit"}
              >
                {loading === "edit" ? "保存中..." : "保存修改"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {showCategoryModal ? (
        <div className="modal-backdrop" onClick={() => setShowCategoryModal(false)}>
          <div className="modal-card" onClick={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <div>
                <p className="section-kicker">分类管理</p>
                <h2>全部分类</h2>
              </div>
              <button className="button" onClick={() => setShowCategoryModal(false)}>
                关闭
              </button>
            </div>

            <div className="modal-body">
              <div className="tag-input-row compact-category-toolbar">
                <input
                  className="search-input"
                  value={newCategory}
                  onChange={(event) => setNewCategory(event.target.value)}
                  placeholder="新增分类"
                />
                <button
                  className="button"
                  onClick={() => void handleAddMetadata("category")}
                  disabled={loading === "metadata"}
                >
                  新增
                </button>
              </div>
              {metadataError ? <p className="error">{metadataError}</p> : null}

              <div className="table-shell compact-category-table">
                <table className="inventory-table">
                  <thead>
                    <tr>
                      <th>分类名称</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {metadata.categories.length > 0 ? (
                      metadata.categories.map((category) => (
                        <tr key={category}>
                          <td>{category}</td>
                          <td>
                            <div className="row-actions">
                              <button
                                className="button small"
                                onClick={() => void handleRenameMetadata("category", category)}
                                disabled={loading === "metadata"}
                              >
                                修改
                              </button>
                              <button
                                className="button danger small"
                                onClick={() => void handleDeleteMetadata("category", category)}
                                disabled={loading === "metadata"}
                              >
                                删除
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={2} className="empty-cell">
                          暂无分类
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
