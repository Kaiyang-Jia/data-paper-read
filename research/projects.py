"""Persist a research question, criteria and screening decisions as a single revision."""
import json
import re
import time

from research.requirements import validate_requirements

ID_PATTERN = re.compile(r'[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}')


def project_id(value):
    if not isinstance(value, str) or not ID_PATTERN.fullmatch(value):
        raise ValueError('课题标识无效。')
    return value


def string(data, key, limit, required=False):
    value = data.get(key, '')
    if not isinstance(value, str) or len(value) > limit or (required and not value.strip()):
        raise ValueError('课题名称、研究问题或候选记录格式不正确。')
    return value


def validate_project(data):
    title = string(data, 'name', 160, True).strip()
    question = string(data, 'question', 1000).strip()
    requirements = validate_requirements(data.get('requirements'))
    entries = data.get('candidates')
    if not isinstance(entries, list) or len(entries) > 200:
        raise ValueError('每个课题最多保存 200 个候选。')
    candidates, seen = [], set()
    for entry in entries:
        if not isinstance(entry, dict) or not isinstance(entry.get('article'), dict):
            raise ValueError('候选数据格式不正确。')
        source = entry['article']
        article = {'title': string(source, 'title', 3000, True)}
        for key, limit in (('doi', 600), ('url', 2048), ('titleCn', 3000)):
            value = string(source, key, limit)
            if value:
                article[key] = value
        identity = (article.get('doi') or article.get('url') or article['title']).strip().lower()
        status = entry.get('status')
        if identity in seen or status not in ('pending', 'adopted', 'excluded'):
            raise ValueError('候选数据重复或筛选状态无效。')
        seen.add(identity)
        candidates.append({'article': article, 'status': status, 'reason': string(entry, 'reason', 4000)})
    return {'name': title, 'question': question, 'requirements': requirements, 'candidates': candidates}


class ProjectConflict(Exception):
    pass


def list_projects(store, owner):
    with store.transaction() as conn:
        rows = store.execute(conn, '''SELECT id, name, updated_at, candidate_count FROM research_projects
            WHERE user_id = ? ORDER BY updated_at DESC, id''', (owner,)).fetchall()
    return [{'id': r['id'], 'name': r['name'], 'updatedAt': r['updated_at'], 'count': r['candidate_count']} for r in rows]


def get_project(store, owner, identifier):
    with store.transaction() as conn:
        row = store.execute(conn, 'SELECT body, revision, updated_at FROM research_projects WHERE user_id = ? AND id = ?',
                            (owner, identifier)).fetchone()
    if row:
        return {**json.loads(row['body']), 'id': identifier, 'revision': row['revision'], 'updatedAt': row['updated_at']}


def save_project(store, owner, data):
    identifier = project_id(data.get('id'))
    revision = data.get('revision')
    if type(revision) is not int or revision < 0:
        raise ValueError('课题版本无效。')
    content = validate_project(data)
    body = json.dumps(content, ensure_ascii=False, sort_keys=True)
    if len(body.encode('utf-8')) > 512000:
        raise ValueError('课题内容超过 500 KB，请精简候选或理由。')
    with store.transaction() as conn:
        store.lock_user(conn, owner)
        row = store.execute(conn, 'SELECT revision, body, updated_at FROM research_projects WHERE user_id = ? AND id = ?',
                            (owner, identifier)).fetchone()
        if row and row['body'] == body:
            return {**content, 'id': identifier, 'revision': row['revision'], 'updatedAt': row['updated_at']}
        if revision != (row['revision'] if row else 0):
            raise ProjectConflict()
        now = int(time.time() * 1000)
        values = (content['name'], len(content['candidates']), body, revision + 1, now, owner, identifier)
        if row:
            store.execute(conn, '''UPDATE research_projects SET name=?, candidate_count=?, body=?, revision=?, updated_at=?
                WHERE user_id=? AND id=?''', values)
        else:
            store.execute(conn, '''INSERT INTO research_projects (name,candidate_count,body,revision,updated_at,user_id,id)
                VALUES (?,?,?,?,?,?,?)''', values)
    return {**content, 'id': identifier, 'revision': revision + 1, 'updatedAt': now}
