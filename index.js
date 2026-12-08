/**
 * Claude 自定义模型名
 *
 * 在「API 连接 → 聊天补全 → Claude → Claude 模型」下拉框下面加一个输入框。
 * 填进去的模型名会作为真正的选项加进下拉框，所以酒馆自己的设置保存、预设、
 * 连接配置和 /model 命令都按普通模型对待它。
 */

const LOG = '[Claude 自定义模型]';
const MODULE = 'claude_custom_model';
const SELECT_ID = 'model_claude_select';
const GROUP_ID = 'ccm_custom_group';
const BLOCK_ID = 'ccm_block';
const CLAUDE_SOURCE = 'claude';

const DEFAULTS = Object.freeze({
    /** 用户加过的模型名 */
    models: [],
    /** 正在用的自定义模型；用的是酒馆自带的模型时为空 */
    active: '',
    /** 用自定义模型时不发送 temperature / top_p / top_k */
    stripSampling: true,
    /** 用自定义模型时把结尾的 assistant 消息（预填充）改成 user */
    fixPrefill: true,
});

/** 输入框的候选提示。只是提示，可以填任何名字。 */
const SUGGESTIONS = [
    'claude-fable-5-2',
    'claude-opus-5-5',
    'claude-sonnet-5-5',
    'claude-haiku-5-5',
    'claude-fable-5-1',
    'claude-fable-5',
    'claude-opus-5',
    'claude-sonnet-5',
    'claude-opus-4-8',
    'claude-opus-4-7',
    'claude-opus-4-6',
    'claude-sonnet-4-6',
    'claude-haiku-4-5',
];

/** 酒馆的 oai_settings（聊天补全设置），找不到时为 null */
let oai = null;

function ctx() {
    return SillyTavern.getContext();
}

function toast(type, text) {
    globalThis.toastr?.[type]?.(text, '', { timeOut: 2500 });
}

function getSettings() {
    const all = ctx().extensionSettings;
    if (!all[MODULE] || typeof all[MODULE] !== 'object') {
        all[MODULE] = structuredClone(DEFAULTS);
    }
    return all[MODULE];
}

/** 补默认值、清掉坏数据，加载时调一次 */
function normalizeSettings() {
    const s = getSettings();
    for (const [key, value] of Object.entries(DEFAULTS)) {
        if (s[key] === undefined) {
            s[key] = structuredClone(value);
        }
    }
    const models = Array.isArray(s.models) ? s.models : [];
    s.models = [...new Set(models.filter(m => typeof m === 'string').map(m => m.trim()).filter(m => m && !/\s/.test(m)))];
    if (typeof s.active !== 'string') {
        s.active = '';
    }
}

function saveSettings() {
    ctx().saveSettingsDebounced();
}

async function resolveOaiSettings() {
    const fromContext = ctx().chatCompletionSettings;
    if (fromContext) {
        return fromContext;
    }
    // 1.13 以前的 getContext() 里没有 chatCompletionSettings
    try {
        const module = await import('../../../openai.js');
        return module.oai_settings ?? null;
    } catch (error) {
        console.warn(LOG, '读不到酒馆的聊天补全设置，部分功能会受限', error);
        return null;
    }
}

/** @returns {HTMLSelectElement | null} */
function getSelect() {
    return /** @type {HTMLSelectElement | null} */ (document.getElementById(SELECT_ID));
}

function currentClaudeModel() {
    return oai?.claude_model || getSelect()?.value || '';
}

/** 酒馆自带的列表里有没有这个模型（不算本扩展加的选项） */
function isBuiltin(name) {
    const select = getSelect();
    if (!select || !name) {
        return false;
    }
    return Array.from(select.options).some(o => o.value === name && o.parentElement?.id !== GROUP_ID);
}

/** 是不是本扩展管理的自定义模型 */
function isCustom(name) {
    return Boolean(name) && getSettings().models.includes(name) && !isBuiltin(name);
}

/** 把自定义模型作为选项放进下拉框最上面的「自定义模型」分组 */
function renderOptions() {
    const select = getSelect();
    if (!select) {
        return;
    }
    const current = currentClaudeModel();
    document.getElementById(GROUP_ID)?.remove();

    const names = getSettings().models.filter(m => !isBuiltin(m));
    if (names.length) {
        const group = document.createElement('optgroup');
        group.id = GROUP_ID;
        group.label = '自定义模型';
        for (const name of names) {
            const option = document.createElement('option');
            option.value = name;
            option.textContent = name;
            group.append(option);
        }
        select.prepend(group);
    }

    if (current && Array.from(select.options).some(o => o.value === current)) {
        select.value = current;
    }
}

/** 把 Claude 模型换成 name，尽量走酒馆自己的切换流程（会顺带调整上下文上限并保存设置） */
function setClaudeModel(name) {
    const select = getSelect();
    if (!select) {
        return;
    }
    if (!oai || oai.chat_completion_source === CLAUDE_SOURCE) {
        $(select).val(name).trigger('change');
    } else {
        select.value = name;
    }
    if (oai && oai.claude_model !== name) {
        // 两种情况会走到这里：当前来源不是 Claude；或者酒馆把模型名里的第一个 "-v" 改成了 "-"
        oai.claude_model = name;
        select.value = name;
        saveSettings();
    }
}

function applyModel(name) {
    setClaudeModel(name);
    getSettings().active = isCustom(name) ? name : '';
    saveSettings();
    renderList();
}

function useModel(input) {
    const name = String(input.value ?? '').trim();
    if (!name) {
        toast('warning', '先填模型名');
        return;
    }
    if (/\s/.test(name)) {
        toast('warning', '模型名里不能有空格');
        return;
    }
    if (name.length > 200) {
        toast('warning', '模型名太长了');
        return;
    }

    input.value = '';
    if (isBuiltin(name)) {
        applyModel(name);
        toast('info', `${name} 酒馆列表里本来就有，已切换`);
        return;
    }

    const s = getSettings();
    if (!s.models.includes(name)) {
        s.models.push(name);
    }
    saveSettings();
    renderOptions();
    applyModel(name);
    toast('success', `已切换到 ${name}`);
}

function removeModel(name) {
    const s = getSettings();
    const wasCurrent = currentClaudeModel() === name;
    s.models = s.models.filter(m => m !== name);
    if (s.active === name) {
        s.active = '';
    }
    saveSettings();
    renderOptions();

    if (wasCurrent && !isBuiltin(name)) {
        // 换回酒馆自带列表里的第一个模型
        const fallback = Array.from(getSelect()?.options ?? []).find(o => o.value && o.parentElement?.id !== GROUP_ID)?.value;
        if (fallback) {
            setClaudeModel(fallback);
            toast('info', `已删除 ${name}，模型换成了 ${fallback}`);
        }
    } else {
        toast('info', `已删除 ${name}`);
    }
    renderList();
}

/** 下拉框变化时（手动选、/model、预设、切换来源）同步本扩展的状态 */
function onSelectChange() {
    const select = getSelect();
    if (!select) {
        return;
    }
    const s = getSettings();
    let value = select.value;

    if (oai && !value) {
        // 酒馆会把含 "-v" 的模型名改掉（claude-x-v2 → claude-x-2），改完在下拉框里找不到，就显示成空白。按原名找回来。
        const original = s.models.find(m => m !== oai.claude_model && m.replace('-v', '-') === oai.claude_model);
        if (original) {
            oai.claude_model = original;
            select.value = original;
            value = original;
        }
    }

    s.active = isCustom(value) ? value : '';
    saveSettings();
    renderList();
}

/**
 * 酒馆加载设置时，下拉框里还没有自定义选项（扩展比设置晚加载）。
 * 如果当时来源是 Claude，酒馆会把模型重置成默认值；这里把显示和模型都恢复过来。
 */
function restoreAfterLoad() {
    const select = getSelect();
    if (!select || !oai) {
        return;
    }
    const s = getSettings();
    const current = oai.claude_model;

    if (isCustom(current)) {
        if (select.value !== current) {
            select.value = current;
        }
        s.active = current;
        return;
    }

    if (isCustom(s.active)) {
        console.info(LOG, `加载设置时下拉框里还没有 ${s.active}，模型被重置成了 ${current}，现在换回来`);
        applyModel(s.active);
    }
}

/** 发请求前改参数。只在 Claude 来源、并且用的是自定义模型时生效。 */
function onChatCompletionSettingsReady(data) {
    try {
        if (!data || data.chat_completion_source !== CLAUDE_SOURCE) {
            return;
        }
        if (!isCustom(String(data.model ?? ''))) {
            return;
        }
        const s = getSettings();
        if (s.stripSampling) {
            delete data.temperature;
            delete data.top_p;
            delete data.top_k;
        }
        if (s.fixPrefill) {
            moveTrailingAssistantToUser(data);
        }
    } catch (error) {
        console.error(LOG, '处理请求参数时出错', error);
    }
}

/** 新版酒馆对它认识的、不支持预填充的模型也是这么处理的：结尾的 assistant 消息改成 user 发出去 */
function moveTrailingAssistantToUser(data) {
    if (!Array.isArray(data.messages)) {
        return;
    }
    // 复制一份再改，不动酒馆原来的消息对象
    const messages = data.messages.map(m => (m && typeof m === 'object' ? { ...m } : m));
    const prefill = typeof data.assistant_prefill === 'string' ? data.assistant_prefill.trimEnd() : '';
    let changed = false;

    if (prefill) {
        messages.push({ role: 'assistant', content: prefill });
        changed = true;
    }
    if (typeof data.assistant_prefill === 'string') {
        data.assistant_prefill = '';
    }

    for (let i = messages.length - 1; i >= 0; i--) {
        const message = messages[i];
        if (!message || message.role !== 'assistant') {
            break;
        }
        if (Array.isArray(message.tool_calls) && message.tool_calls.length) {
            break;
        }
        message.role = 'user';
        changed = true;
    }

    if (changed) {
        data.messages = messages;
    }
}

function renderList() {
    const list = document.getElementById('ccm_list');
    if (!list) {
        return;
    }
    const s = getSettings();
    const current = currentClaudeModel();
    list.replaceChildren();

    for (const name of s.models) {
        const chip = document.createElement('div');
        chip.className = 'ccm-chip';
        chip.classList.toggle('ccm-chip--active', name === current);

        const label = document.createElement('span');
        label.className = 'ccm-chip-name';
        label.textContent = isBuiltin(name) ? `${name}（酒馆已自带）` : name;
        label.title = '切换到这个模型';
        label.addEventListener('click', () => applyModel(name));

        const remove = document.createElement('span');
        remove.className = 'ccm-chip-remove fa-solid fa-xmark';
        remove.title = '从列表里删掉';
        remove.addEventListener('click', () => removeModel(name));

        chip.append(label, remove);
        list.append(chip);
    }
    list.hidden = s.models.length === 0;
}

function bindCheckbox(element, key) {
    element.checked = Boolean(getSettings()[key]);
    element.addEventListener('change', () => {
        getSettings()[key] = element.checked;
        saveSettings();
    });
}

function buildUi() {
    const select = getSelect();
    if (!select || document.getElementById(BLOCK_ID)) {
        return;
    }

    const block = document.createElement('div');
    block.id = BLOCK_ID;
    block.className = 'ccm-block';
    block.innerHTML = `
        <div class="ccm-title">自定义模型名 <small>列表里没有的模型填在这里</small></div>
        <div class="ccm-row">
            <input id="ccm_input" class="text_pole" type="text" list="ccm_suggestions"
                placeholder="例如 claude-opus-5-5" autocomplete="off" autocapitalize="off" spellcheck="false">
            <div id="ccm_use" class="menu_button" title="加进下拉框并切换到这个模型">使用</div>
        </div>
        <datalist id="ccm_suggestions"></datalist>
        <div id="ccm_list" class="ccm-list"></div>
        <details class="ccm-compat">
            <summary>兼容选项（只对自定义模型生效）</summary>
            <label class="checkbox_label">
                <input id="ccm_strip_sampling" type="checkbox">
                <span>不发送 temperature / top_p / top_k</span>
            </label>
            <small>Opus 4.7 以后和 Claude 5 系列不收这几个参数，带上会报 400。酒馆不认识新模型名时会照常发送。</small>
            <label class="checkbox_label">
                <input id="ccm_fix_prefill" type="checkbox">
                <span>结尾的 assistant 预填充改成 user 发送</span>
            </label>
            <small>Opus 4.6 以后的模型不支持预填充，预设最后一条是 AI 消息或填了「助手预填」时会报 400。</small>
        </details>`;
    select.insertAdjacentElement('afterend', block);

    const datalist = block.querySelector('#ccm_suggestions');
    for (const name of SUGGESTIONS) {
        const option = document.createElement('option');
        option.value = name;
        datalist.append(option);
    }

    const input = /** @type {HTMLInputElement} */ (block.querySelector('#ccm_input'));
    block.querySelector('#ccm_use').addEventListener('click', () => useModel(input));
    input.addEventListener('keydown', event => {
        if (event.key === 'Enter') {
            event.preventDefault();
            useModel(input);
        }
    });

    bindCheckbox(block.querySelector('#ccm_strip_sampling'), 'stripSampling');
    bindCheckbox(block.querySelector('#ccm_fix_prefill'), 'fixPrefill');
}

async function init() {
    const select = getSelect();
    if (!select) {
        console.warn(LOG, `页面里没有 #${SELECT_ID}，扩展不工作`);
        return;
    }

    oai = await resolveOaiSettings();
    normalizeSettings();
    renderOptions();
    buildUi();
    restoreAfterLoad();
    renderList();

    $(select).on('change', onSelectChange);

    const { eventSource, eventTypes, event_types } = ctx();
    const types = eventTypes ?? event_types;
    eventSource.on(types.CHAT_COMPLETION_SETTINGS_READY, onChatCompletionSettingsReady);
    if (types.APP_READY) {
        eventSource.on(types.APP_READY, () => {
            renderOptions();
            renderList();
        });
    }

    console.info(LOG, '已加载');
}

jQuery(() => {
    init().catch(error => console.error(LOG, '初始化失败', error));
});
