const Comment = require('../models/Comment');
const Teaching = require('../models/Teaching');
const { serializeComment } = require('../services/serializers');
const { clampInt } = require('../utils/helpers');

const STAFF_ROLES = new Set(['admin', 'moderator']);

function isStaff(user) {
  return STAFF_ROLES.has(user?.role);
}

exports.getCommentsByTeaching = async (req, res) => {
  const page = clampInt(req.query.page, { min: 1, max: 10000, fallback: 1 });
  const limit = clampInt(req.query.limit, { min: 1, max: 100, fallback: 50 });
  const sort = ['newest', 'oldest', 'liked'].includes(req.query.sort) ? req.query.sort : 'newest';

  const comments = await Comment.findByTeachingId(
    req.params.teachingId,
    page,
    limit,
    sort,
    req.user?.id || null,
  );
  res.json(comments.map((comment) => serializeComment(comment, req)));
};

exports.addComment = async (req, res) => {
  const teaching = await Teaching.findById(req.params.teachingId);
  if (!teaching) return res.status(404).json({ error: 'Video haijapatikana' });

  const comment = await Comment.create({
    teachingId: req.params.teachingId,
    userId: req.user.id,
    content: req.body.content,
  });
  const full = await Comment.findById(comment.id, req.user.id);
  res.status(201).json(serializeComment(full || comment, req));
};

exports.replyToComment = async (req, res) => {
  const parent = await Comment.findById(req.params.commentId);
  if (!parent) return res.status(404).json({ error: 'Maoni hayapatikani' });

  // Replies are one level deep: replying to a reply attaches to its parent.
  const reply = await Comment.create({
    teachingId: parent.teaching_id,
    userId: req.user.id,
    content: req.body.content,
    parentId: parent.parent_id || parent.id,
  });
  const full = await Comment.findById(reply.id, req.user.id);
  return res.status(201).json(serializeComment(full || reply, req));
};

exports.updateComment = async (req, res) => {
  const comment = await Comment.findById(req.params.commentId);
  if (!comment) return res.status(404).json({ error: 'Maoni hayapatikani' });
  if (comment.user_id !== req.user.id) {
    return res.status(403).json({ error: 'Unaweza tu kubadilisha maoni yako mwenyewe' });
  }

  await Comment.updateContent(req.params.commentId, req.body.content);
  const updated = await Comment.findById(req.params.commentId, req.user.id);
  return res.json(serializeComment(updated, req));
};

exports.deleteComment = async (req, res) => {
  const comment = await Comment.findById(req.params.commentId);
  if (!comment) return res.status(404).json({ error: 'Maoni hayapatikani' });
  if (comment.user_id !== req.user.id && !isStaff(req.user)) {
    return res.status(403).json({ error: 'Huna ruhusa ya kufuta maoni haya' });
  }

  await Comment.deleteById(req.params.commentId);
  return res.json({ message: 'Maoni yamefutwa kikamilifu', id: req.params.commentId });
};

exports.toggleCommentLike = async (req, res) => {
  const comment = await Comment.findById(req.params.commentId);
  if (!comment) return res.status(404).json({ error: 'Maoni hayapatikani' });

  const { liked, likes } = await Comment.toggleLike(req.params.commentId, req.user.id);
  return res.json({ liked, likes });
};

async function setPinned(req, res, pinned) {
  const updated = await Comment.setPinned(req.params.commentId, pinned);
  if (!updated) return res.status(404).json({ error: 'Maoni hayapatikani' });
  return res.json(serializeComment(await Comment.findById(req.params.commentId, req.user.id), req));
}

exports.pinComment = (req, res) => setPinned(req, res, true);
exports.unpinComment = (req, res) => setPinned(req, res, false);
