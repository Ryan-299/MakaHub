import React, { useState, useEffect, useMemo } from 'react';
import {
  Star,
  ThumbsUp,
  ThumbsDown,
  Reply,
  CornerDownRight,
  Edit2,
  Trash2,
  AlertCircle,
  ShieldAlert,
  CheckCircle,
  X,
  Lock,
  Clock,
  Check,
  Eye
} from 'lucide-react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '../../convex/_generated/api';
import type { Id } from '../../convex/_generated/dataModel';
import type { ReviewStatus } from '../../convex/reviews';
import { PropertyListing, PropertyReview } from '../types';
import { useApp } from '../context/AppContext';
import { takeReviewIntent } from '../utils/reviewIntent';

interface ReviewListProps {
  property: PropertyListing;
}
const formatReviewDate = (dateString: string) => {
  const date = new Date(dateString);

  if (Number.isNaN(date.getTime())) {
    return dateString;
  }

  return date.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
};
type StayKind = 'stayed' | 'viewed';

/** Reviews left after a real stay or viewing carry these extra fields. */
type StayReview = PropertyReview & {
  stayKind?: StayKind;
  stayDate?: string;
  requestId?: string;
};

/** "Dec 2026" from "2026-12-23". */
const monthYear = (date: string) => {
  const parsed = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
};

export const stayLabel = (kind: StayKind, date?: string) => {
  const when = date ? monthYear(date) : '';
  const what = kind === 'stayed' ? 'Stayed here' : 'Viewed this place';
  return when ? `${what} · ${when}` : what;
};

export const StayBadge: React.FC<{ kind: StayKind; date?: string }> = ({ kind, date }) => (
  <span
    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${kind === 'stayed'
      ? 'bg-blue-50 text-blue-800 dark:bg-blue-950/40 dark:text-blue-200'
      : 'bg-[#F4E4D0] text-[#7A4F24] dark:bg-[#2A2118] dark:text-[#E2BE95]'
      }`}
  >
    {kind === 'stayed' ? <Check className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
    {stayLabel(kind, date)}
  </span>
);

const daysLeftText = (days: number) => (days === 1 ? '1 day left' : `${days} days left`);

/** The message a Convex error carries, for showing in the form. */
const errorText = (error: unknown) => {
  const data = (error as { data?: unknown } | null)?.data;
  return typeof data === 'string' ? data : 'Something went wrong. Please try again.';
};

export const ReviewList: React.FC<ReviewListProps> = ({ property }) => {
  const {
    getPropertyReviews,
    addReviewReply,
    editReviewReply,
    editReview,
    deleteReviewReply,
    deleteOwnReview,
    reportReview,
    currentUser,
    targetReviewId,
    setTargetReviewId
  } = useApp();

  const [modalOpen, setModalOpen] = useState(false);
  const [showAllReviews, setShowAllReviews] = useState(false);
  const [highlightedReviewId, setHighlightedReviewId] = useState<string | null>(null);
  const [editingReviewId, setEditingReviewId] = useState<string | null>(null);
  const [editReviewText, setEditReviewText] = useState('');
  const [deleteReviewConfirmId, setDeleteReviewConfirmId] = useState<string | null>(null);


  // Active reply form states
  const [replyingReviewId, setReplyingReviewId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState<string>('');
  const [editingReplyId, setEditingReplyId] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [reportingReviewId, setReportingReviewId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState<string>('');

  const reviews = getPropertyReviews(property.id) as StayReview[];
  const isBnb = property.type === 'BnB';

  // Only people who stayed (BnBs) or viewed (rentals) can review, for 7 days.
  const reviewStatus = useQuery(api.reviews.myReviewStatus, { propertyId: property.id });
  const addReviewMutation = useMutation(api.reviews.add);
  const editReviewMutation = useMutation(api.reviews.editReview);

  const myReview =
    reviewStatus?.state === 'reviewed'
      ? reviews.find((review) => review.id === reviewStatus.reviewId)
      : undefined;
  const canWrite =
    reviewStatus?.state === 'open' ||
    (reviewStatus?.state === 'reviewed' && reviewStatus.canEdit);

  // "Leave a review" in the chat opens the form here.
  useEffect(() => {
    if (!reviewStatus) return;
    if (takeReviewIntent(property.id) && canWrite) setModalOpen(true);
  }, [reviewStatus, canWrite, property.id]);

  const handleSubmitReview = async (
    revData: Omit<PropertyReview, 'id' | 'propertyId' | 'date'>,
    privateNote: string
  ) => {
    if (reviewStatus?.state === 'reviewed') {
      await editReviewMutation({
        reviewId: reviewStatus.reviewId as Id<'reviews'>,
        rating: revData.rating,
        comment: revData.comment ?? '',
        updatedAt: new Date().toISOString(),
        privateNote,
      });
    } else if (reviewStatus?.state === 'open') {
      await addReviewMutation({
        propertyId: property.id,
        requestId: reviewStatus.requestId,
        rating: revData.rating,
        comment: revData.comment,
        ...(privateNote ? { privateNote } : {}),
      });
    } else {
      throw { data: isBnb ? 'Review after your stay.' : 'Review after your viewing.' };
    }
    setModalOpen(false);
  };
  // Dynamic calculated average rating directly from actual review records
  const { averageRating, ratingCount } = useMemo(() => {
    const ratedReviews = reviews.filter(
      (review) => typeof review.rating === 'number'
    );

    const sum = ratedReviews.reduce(
      (acc, review) => acc + (review.rating ?? 0),
      0
    );

    const avg =
      ratedReviews.length > 0
        ? Math.round((sum / ratedReviews.length) * 10) / 10
        : 0;

    return {
      averageRating: avg,
      ratingCount: ratedReviews.length,
    };
  }, [reviews]);

  // Auto-scroll and highlight target review when targetReviewId is set
  useEffect(() => {
    if (!targetReviewId) return;

    setHighlightedReviewId(targetReviewId);

    const scrollTimer = setTimeout(() => {
      const reviewElement =
        document.getElementById(`review-${targetReviewId}`) ||
        document.getElementById(`property-review-${targetReviewId}`);

      if (reviewElement) {
        reviewElement.scrollIntoView({
          behavior: 'smooth',
          block: 'center'
        });
      } else {
        const sectionElement =
          document.getElementById('tenant-ratings-section') ||
          document.getElementById('property-reviews-section');
        if (sectionElement) {
          sectionElement.scrollIntoView({
            behavior: 'smooth',
            block: 'start'
          });
        }
      }
    }, 120);

    const clearTimer = setTimeout(() => {
      setHighlightedReviewId(null);
      setTargetReviewId(null);
    }, 3800);

    return () => {
      clearTimeout(scrollTimer);
      clearTimeout(clearTimer);
    };
  }, [targetReviewId, setTargetReviewId]);

  // Strictly only the lister who owns this reviewed property can reply or manage replies
  const isPropertyOwner =
    currentUser?.role === 'lister' &&
    currentUser?.id &&
    property.lister?.id === currentUser.id;

  const handleStartReply = (rev: PropertyReview) => {
    setReplyingReviewId(rev.id);
    setEditingReplyId(null);
    setReplyText('');
    setDeleteConfirmId(null);
  };

  const handleStartEdit = (rev: PropertyReview) => {
    if (rev.reply) {
      setReplyingReviewId(null);
      setEditingReplyId(rev.id);
      setReplyText(rev.reply.replyText);
      setDeleteConfirmId(null);
    }
  };

  const handlePostReply = (reviewId: string) => {
    if (!replyText.trim()) return;
    addReviewReply(reviewId, replyText.trim());
    setReplyingReviewId(null);
    setReplyText('');
  };

  const handleSaveEdit = (reviewId: string) => {
    if (!replyText.trim()) return;
    editReviewReply(reviewId, replyText.trim());
    setEditingReplyId(null);
    setReplyText('');
  };

  const handleDeleteReply = (reviewId: string) => {
    deleteReviewReply(reviewId);
    setDeleteConfirmId(null);
  };

  const handleReport = (reviewId: string) => {
    reportReview(reviewId, reportReason.trim() || 'Inappropriate review content');
    setReportingReviewId(null);
    setReportReason('');
  };

  return (
    <div
      id="tenant-ratings-section"
      className="bg-[#F7F3EC] dark:bg-[#151515] rounded-2xl border border-[#E7DED2] dark:border-neutral-800 p-5 sm:p-6 shadow-[5px_5px_12px_rgba(28,22,16,0.10),-5px_-5px_12px_rgba(255,255,255,0.92)] dark:shadow-[5px_5px_12px_rgba(0,0,0,0.45),-3px_-3px_8px_rgba(255,255,255,0.03)] space-y-5"
    >
      {/* Header */}
      <div>
        <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--rentike-bronze)] font-sans">
          {isBnb ? 'Guest Ratings' : 'Tenant Ratings'}
        </span>

        <h2 className="mt-1 text-2xl sm:text-[28px] font-editorial font-semibold tracking-tight text-neutral-950 dark:text-[#F5F5F5]">
          Reviews <span className="text-[var(--rentike-bronze)]">& Ratings</span>
        </h2>

        <p className="mt-1 text-xs sm:text-sm text-neutral-500 dark:text-[#8A8A8A] font-sans">
          {isBnb ? 'What guests say about their stay' : 'What people say after viewing'}
        </p>
      </div>

      {/* Rating Summary */}
      <div className="rounded-2xl bg-[#FBF8F2] dark:bg-[#1B1B1B] border border-[#E7DED2] dark:border-neutral-800 p-4 shadow-[3px_3px_8px_rgba(28,22,16,0.07),-3px_-3px_8px_rgba(255,255,255,0.75)] dark:shadow-[3px_3px_8px_rgba(0,0,0,0.28)]">
        <div className="grid grid-cols-[88px_1fr] gap-4 items-center">

          {/* Score */}
          <div className="min-h-[100px] rounded-2xl bg-[#F2E7D8]/70 dark:bg-[#24201C] flex flex-col items-center justify-center">
            <span className="text-4xl font-editorial font-semibold text-[var(--rentike-bronze)] leading-none">
              {ratingCount > 0 ? averageRating.toFixed(1) : 'New'}
            </span>

            {ratingCount > 0 && (
              <span className="mt-2 text-[9px] font-bold uppercase tracking-[0.18em] text-[var(--rentike-bronze)]">
                Out of 5
              </span>
            )}
          </div>

          {/* Rating details */}
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <Star className="w-4 h-4 text-yellow-400 fill-yellow-400" />

              <span className="text-sm font-bold text-neutral-950 dark:text-[#F5F5F5] font-sans">
                {ratingCount > 0 ? averageRating.toFixed(1) : 'New'}
              </span>
            </div>

            <p className="mt-2 text-sm font-semibold text-neutral-900 dark:text-[#F5F5F5] font-sans">
              {ratingCount > 0
                ? `Based on ${ratingCount} ${ratingCount === 1 ? 'rating' : 'ratings'}`
                : 'No ratings yet'}
            </p>


          </div>
        </div>
      </div>

      {/* Who can review: guests who stayed (BnBs) or people who viewed (rentals) */}
      {!isPropertyOwner && reviewStatus && reviewStatus.state !== 'owner' && (
        <ReviewGate status={reviewStatus} onWrite={() => setModalOpen(true)} />
      )}


      {/* Individual Review Cards */}
      <div className="space-y-4 pt-1">
        {reviews.length === 0 ? (
          <div className="text-center py-10 bg-neutral-50 dark:bg-[#151515] rounded-2xl border border-neutral-200 dark:border-[#292929] text-neutral-500 dark:text-[#8A8A8A] text-sm font-sans">
            <p className="font-semibold text-neutral-800 dark:text-[#E0E0E0]">No ratings yet</p>
            <p className="text-xs text-neutral-500 dark:text-[#8A8A8A] mt-1">
              {isBnb ? 'Reviews come from guests who stayed.' : 'Reviews come from people who viewed.'}
            </p>
          </div>
        ) : (
          [...reviews]
            .sort(
              (a, b) =>
                new Date(b.date).getTime() - new Date(a.date).getTime()
            )
            .slice(0, showAllReviews ? reviews.length : 1)
            .map((rev) => {
              const isReplying = replyingReviewId === rev.id;
              const isEditing = editingReplyId === rev.id;
              const isDeleting = deleteConfirmId === rev.id;
              const isReporting = reportingReviewId === rev.id;
              const isHighlighted = highlightedReviewId === rev.id;
              const hasComment = rev.comment && rev.comment.trim().length > 0;
              const isReviewAuthor = currentUser?.id === rev.authorId;

              return (
                <div
                  key={rev.id}
                  id={`review-${rev.id}`}
                  className={`p-4 sm:p-5 rounded-2xl border space-y-3.5 transition-all duration-500 font-sans ${isHighlighted
                    ? 'border-black dark:border-white ring-2 ring-black dark:ring-white bg-neutral-50/90 dark:bg-[#181818] shadow-md scale-[1.008]'
                    : 'border-neutral-200 dark:border-[#292929] bg-white dark:bg-[#151515] shadow-2xs'
                    }`}
                >
                  {/* Highlight Badge when navigated from notification */}
                  {isHighlighted && (
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-black dark:bg-white text-white dark:text-black text-[11px] font-bold rounded-lg mb-1 animate-pulse">
                      <CheckCircle className="w-3.5 h-3.5 text-emerald-400 dark:text-emerald-600" />
                      <span>Review & Lister Response</span>
                    </div>
                  )}

                  {/* Reviewer Header: Name, Date, Overall Star Rating */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3">
                      {rev.authorAvatar ? (
                        <img
                          src={rev.authorAvatar}
                          alt={rev.authorName}
                          className="w-10 h-10 rounded-full object-cover border border-neutral-200 dark:border-[#333333]"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-neutral-100 dark:bg-[#222222] flex items-center justify-center text-neutral-700 dark:text-[#E0E0E0] font-bold">
                          {rev.authorName.charAt(0)}
                        </div>
                      )}
                      <div>
                        <h4 className="text-sm font-bold text-neutral-900 dark:text-[#F5F5F5]">{rev.authorName}</h4>
                        <p className="text-[11px] text-neutral-400 dark:text-[#7D7D7D]">{formatReviewDate(rev.date)}</p>
                        {rev.stayKind && (
                          <div className="mt-1">
                            <StayBadge kind={rev.stayKind} date={rev.stayDate} />
                          </div>
                        )}
                      </div>
                    </div>

                    {typeof rev.rating === 'number' && (
                      <div className="flex items-center gap-1 bg-neutral-100 dark:bg-[#222222] px-2.5 py-1 rounded-lg">
                        <div className="flex items-center gap-0.5">
                          {[1, 2, 3, 4, 5].map((starIndex) => (
                            <Star
                              key={starIndex}
                              className={`w-3.5 h-3.5 ${starIndex <= rev.rating!
                                ? 'text-yellow-400 fill-yellow-400'
                                : 'text-neutral-300 dark:text-[#4A4A4A]'
                                }`}
                            />
                          ))}
                        </div>

                        <span className="text-xs font-bold text-neutral-900 dark:text-[#F5F5F5] ml-0.5">
                          {rev.rating}.0
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Written Comment (Rendered ONLY if provided) */}
                  {editingReviewId === rev.id ? (
                    <div className="mt-3 p-4 rounded-xl border border-neutral-200 dark:border-[#333333] bg-neutral-50 dark:bg-[#181818] space-y-4">



                      {/* Edit comment */}
                      <div>
                        <p className="text-xs font-semibold mb-2">Your review</p>

                        <textarea
                          rows={3}
                          value={editReviewText}
                          onChange={(e) => setEditReviewText(e.target.value)}
                          className="w-full rounded-lg border border-neutral-200 dark:border-[#333333] bg-white dark:bg-[#111111] px-3 py-2 text-sm outline-none"
                        />
                      </div>




                      {/* Save / Cancel */}
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            editReview(
                              rev.id,
                              rev.rating,
                              editReviewText,
                              rev.wouldRecommend
                            );
                            setEditingReviewId(null);
                          }}
                          className="px-4 py-2 rounded-lg bg-black text-white dark:bg-white dark:text-black text-xs font-semibold"
                        >
                          Save Changes
                        </button>

                        <button
                          type="button"
                          onClick={() => setEditingReviewId(null)}
                          className="px-4 py-2 rounded-lg border border-neutral-300 dark:border-[#444444] text-xs font-semibold"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      {hasComment && (
                        <p className="text-xs sm:text-sm text-neutral-800 dark:text-[#D5D5D5] leading-relaxed">
                          "{rev.comment}"
                        </p>
                      )}

                      {isReviewAuthor && (
                        <div className="mt-1 flex items-center gap-3">
                          {deleteReviewConfirmId === rev.id ? (
                            <>
                              <button
                                type="button"
                                onClick={() => setDeleteReviewConfirmId(null)}
                                className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400"
                              >
                                Cancel
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  deleteOwnReview(rev.id);
                                  setDeleteReviewConfirmId(null);
                                }}
                                className="text-[11px] font-medium text-red-600 dark:text-red-400"
                              >
                                Confirm Delete
                              </button>
                            </>
                          ) : (
                            <>
                              {rev.requestId ? (
                                myReview?.id === rev.id && canWrite && (
                                  <button
                                    type="button"
                                    onClick={() => setModalOpen(true)}
                                    className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400"
                                  >
                                    Edit
                                  </button>
                                )
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingReviewId(rev.id);
                                    setEditReviewText(rev.comment || '');
                                  }}
                                  className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400"
                                >
                                  Edit
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => setDeleteReviewConfirmId(rev.id)}
                                className="text-[11px] font-medium text-red-600 dark:text-red-400"
                              >
                                Delete
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </>
                  )}

                  {/* Recommendation Status */}
                  {rev.wouldRecommend === true && (
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-neutral-900 dark:text-[#F5F5F5] pt-0.5">
                      <ThumbsUp className="w-3.5 h-3.5 text-black dark:text-white" />
                      <span>Recommends this property</span>
                    </div>
                  )}
                  {rev.wouldRecommend === false && (
                    <div className="flex items-center gap-1.5 text-xs fonsetEditReviewRatingt-semibold text-neutral-500 dark:text-[#8A8A8A] pt-0.5">
                      <ThumbsDown className="w-3.5 h-3.5 text-neutral-400 dark:text-[#7D7D7D]" />
                      <span>Does not recommend this property</span>
                    </div>
                  )}

                  {rev.reported && (
                    <div className="inline-flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 rounded border border-amber-200 dark:border-amber-900/50 font-semibold">
                      <ShieldAlert className="w-3 h-3" />
                      <span>Under Review</span>
                    </div>
                  )}

                  {/* Public Lister Response Display */}
                  {rev.reply && !isEditing && (
                    <div
                      id={`lister-response-${rev.id}`}
                      className="mt-3 ml-3 sm:ml-6 pl-4 border-l-2 border-black dark:border-white bg-neutral-50 dark:bg-[#1A1A1A] p-4 rounded-r-2xl space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          {rev.reply.listerAvatar ? (
                            <img
                              src={rev.reply.listerAvatar}
                              alt={rev.reply.listerName}
                              className="w-7 h-7 rounded-full object-cover border border-neutral-300 dark:border-[#383838]"
                            />
                          ) : (
                            <div className="w-7 h-7 rounded-full bg-black dark:bg-white text-white dark:text-black flex items-center justify-center font-bold text-xs">
                              {rev.reply.listerName.charAt(0)}
                            </div>
                          )}
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-bold text-neutral-950 dark:text-[#F5F5F5]">
                                Response from {rev.reply.listerName}
                              </span>
                              <span className="text-[10px] bg-black dark:bg-white text-white dark:text-black font-bold px-1.5 py-0.2 rounded">
                                Property Lister
                              </span>
                            </div>
                            <span className="text-[10px] text-neutral-400 dark:text-[#7D7D7D]">
                              {formatReviewDate(rev.reply.createdAt)}
                              {rev.reply.updatedAt && (
                                <> · Edited {formatReviewDate(rev.reply.updatedAt)}</>
                              )}
                            </span>
                          </div>
                        </div>
                      </div>

                      <p className="text-xs sm:text-sm text-neutral-800 dark:text-[#D5D5D5] leading-relaxed italic pl-0.5">
                        "{rev.reply.replyText}"
                      </p>
                    </div>
                  )}

                  {/* Reply Form for Property Owner (Create or Edit) */}
                  {isPropertyOwner && (isReplying || isEditing) && (
                    <div className="mt-3 ml-2 sm:ml-6 p-4 bg-neutral-50 dark:bg-[#181818] rounded-2xl border border-neutral-200 dark:border-[#292929] space-y-3 animate-in fade-in">
                      <div className="flex items-center gap-2 text-xs font-bold text-neutral-900 dark:text-[#F5F5F5]">
                        <CornerDownRight className="w-3.5 h-3.5 text-black dark:text-white" />
                        <span>
                          {isEditing ? 'Edit Your Official Response' : `Write a Response to ${rev.authorName}`}
                        </span>
                      </div>

                      <textarea
                        rows={3}
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                        placeholder="Write a response to this review..."
                        className="w-full p-3 bg-white dark:bg-[#111111] border border-neutral-300 dark:border-[#383838] text-neutral-900 dark:text-[#F5F5F5] rounded-xl text-xs focus:ring-2 focus:ring-black dark:focus:ring-white focus:outline-none leading-relaxed"
                        autoFocus
                      />

                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setReplyingReviewId(null);
                            setEditingReplyId(null);
                            setReplyText('');
                          }}
                          className="px-3.5 py-1.5 text-xs font-bold text-neutral-600 dark:text-[#A3A3A3] hover:text-black dark:hover:text-white rounded-lg transition-colors cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => (isEditing ? handleSaveEdit(rev.id) : handlePostReply(rev.id))}
                          disabled={!replyText.trim()}
                          className="px-4 py-1.5 text-xs font-bold bg-black dark:bg-white text-white dark:text-black rounded-lg hover:bg-neutral-800 dark:hover:bg-neutral-200 disabled:opacity-50 transition-colors cursor-pointer shadow-2xs"
                        >
                          {isEditing ? 'Save Changes' : 'Post Reply'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Delete Confirmation Prompt */}
                  {isPropertyOwner && isDeleting && (
                    <div className="mt-3 p-3.5 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 rounded-xl text-xs space-y-2 animate-in fade-in">
                      <div className="flex items-center gap-2 text-red-800 dark:text-red-300 font-bold">
                        <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400" />
                        <span>Delete your official response?</span>
                      </div>
                      <p className="text-[11px] text-red-700 dark:text-red-400">
                        This will remove your response. The tenant's original review will remain untouched.
                      </p>
                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setDeleteConfirmId(null)}
                          className="px-3 py-1 text-xs font-bold text-neutral-700 dark:text-[#D5D5D5] hover:text-black dark:hover:text-white cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteReply(rev.id)}
                          className="px-3.5 py-1 text-xs font-bold bg-red-600 hover:bg-red-700 text-white rounded-lg transition-colors cursor-pointer"
                        >
                          Confirm Delete
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Report Form */}
                  {isReporting && (
                    <div className="mt-3 p-3.5 bg-neutral-50 dark:bg-[#181818] border border-neutral-200 dark:border-[#292929] rounded-xl text-xs space-y-2 animate-in fade-in">
                      <span className="font-bold text-neutral-900 dark:text-[#F5F5F5] block">Report Review for Moderation</span>
                      <input
                        type="text"
                        value={reportReason}
                        onChange={(e) => setReportReason(e.target.value)}
                        placeholder="Reason (e.g. spam, abusive language, false claims)..."
                        className="w-full p-2 bg-white dark:bg-[#111111] border border-neutral-300 dark:border-[#383838] text-neutral-900 dark:text-[#F5F5F5] rounded-lg text-xs focus:ring-2 focus:ring-black dark:focus:ring-white focus:outline-none"
                      />
                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setReportingReviewId(null);
                            setReportReason('');
                          }}
                          className="px-3 py-1 text-xs font-bold text-neutral-600 dark:text-[#A3A3A3] hover:text-black dark:hover:text-white cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReport(rev.id)}
                          className="px-3.5 py-1 text-xs font-bold bg-black dark:bg-white text-white dark:text-black rounded-lg hover:bg-neutral-800 dark:hover:bg-neutral-200 cursor-pointer"
                        >
                          Submit Report
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Review Action Controls */}
                  <div className="flex items-center justify-between pt-2 border-t border-neutral-100 dark:border-[#262626] text-xs">
                    {/* Property Owner Controls: Reply / Edit Reply / Delete Reply */}
                    {isPropertyOwner ? (
                      <div className="flex items-center gap-2">
                        {!rev.reply ? (
                          !isReplying && (
                            <button
                              type="button"
                              id={`owner-reply-btn-${rev.id}`}
                              onClick={() => handleStartReply(rev)}
                              className="flex items-center gap-1.5 px-3 py-1.5 bg-black dark:bg-white text-white dark:text-black rounded-lg text-xs font-bold hover:bg-neutral-800 dark:hover:bg-neutral-200 transition-colors cursor-pointer shadow-2xs"
                            >
                              <Reply className="w-3.5 h-3.5" />
                              <span>Reply</span>
                            </button>
                          )
                        ) : (
                          !isEditing &&
                          !isDeleting && (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                id={`owner-edit-reply-btn-${rev.id}`}
                                onClick={() => handleStartEdit(rev)}
                                className="flex items-center gap-1.5 px-3 py-1.5 bg-neutral-100 dark:bg-[#222222] hover:bg-neutral-200 dark:hover:bg-[#2D2D2D] text-neutral-800 dark:text-[#E0E0E0] rounded-lg text-xs font-bold transition-colors cursor-pointer"
                              >
                                <Edit2 className="w-3 h-3" />
                                <span>Edit Reply</span>
                              </button>
                              <button
                                type="button"
                                id={`owner-delete-reply-btn-${rev.id}`}
                                onClick={() => setDeleteConfirmId(rev.id)}
                                className="flex items-center gap-1.5 px-3 py-1.5 bg-neutral-100 dark:bg-[#222222] hover:bg-red-50 dark:hover:bg-red-950/40 text-neutral-700 dark:text-[#D5D5D5] hover:text-red-700 dark:hover:text-red-400 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Delete Reply</span>
                              </button>
                            </div>
                          )
                        )}
                      </div>
                    ) : (
                      <div />
                    )}

                    {/* Report Button (available for both lister or other viewers) */}
                    {!isReporting && (
                      <button
                        type="button"
                        onClick={() => setReportingReviewId(rev.id)}
                        className="text-[11px] text-neutral-400 dark:text-[#7D7D7D] hover:text-neutral-700 dark:hover:text-[#D5D5D5] font-semibold cursor-pointer"
                      >
                        Report Review
                      </button>
                    )}
                  </div>
                </div>
              );
            })
        )}
      </div>

      {/* Write Review Modal */}
      {
        modalOpen && canWrite && reviewStatus && (reviewStatus.state === 'open' || reviewStatus.state === 'reviewed') && (
          <WriteReviewModal
            property={property}
            existingReview={myReview}
            kind={reviewStatus.kind}
            stayDate={reviewStatus.stayDate}
            daysLeft={reviewStatus.daysLeft}
            initialNote={reviewStatus.state === 'reviewed' ? reviewStatus.note : ''}
            allowNote
            onClose={() => setModalOpen(false)}
            onSubmit={handleSubmitReview}
          />
        )
      }
      {reviews.length > 1 && (
        <button
          type="button"
          onClick={() => setShowAllReviews((prev) => !prev)}
          className="w-full mt-4 flex items-center justify-between px-4 py-3.5 rounded-2xl border border-[#E7DED2] dark:border-neutral-800 bg-[#F7F3EC] dark:bg-[#151515] text-neutral-900 dark:text-[#F5F5F5] shadow-[3px_3px_8px_rgba(28,22,16,0.08),-3px_-3px_8px_rgba(255,255,255,0.8)] dark:shadow-[3px_3px_8px_rgba(0,0,0,0.3)]"
        >
          <span className="font-semibold text-sm text-[var(--rentike-bronze)]">
            {showAllReviews ? 'Show fewer reviews' : 'See more reviews'}
          </span>

          <span className="text-lg text-[var(--rentike-bronze)]">
            {showAllReviews ? '↑' : '→'}
          </span>
        </button>
      )}
    </div >
  );
};

/** The button (or a short note) that says whether this person can review. */
const ReviewGate: React.FC<{ status: ReviewStatus; onWrite: () => void }> = ({ status, onWrite }) => {
  const stayed = status.kind === 'stayed';

  if (status.state === 'open' || (status.state === 'reviewed' && status.canEdit)) {
    const editing = status.state === 'reviewed';
    return (
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={onWrite}
          className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-white text-xs font-semibold font-sans hover:opacity-90 transition-opacity ${stayed ? 'bg-[#2563EB]' : 'bg-[var(--rentike-bronze)]'
            }`}
        >
          {editing ? <Edit2 className="w-3.5 h-3.5" /> : <Star className="w-3.5 h-3.5" />}
          <span>{editing ? 'Edit your review' : 'Write a review'}</span>
        </button>
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#7A5212] dark:text-amber-300 font-sans">
          <Clock className="w-3.5 h-3.5" />
          {daysLeftText(status.daysLeft)}
        </span>
      </div>
    );
  }

  if (status.state === 'upcoming') {
    return (
      <div
        className={`flex items-center gap-2 rounded-xl px-3.5 py-2.5 text-xs font-semibold font-sans ${stayed
          ? 'bg-blue-50 text-blue-900 dark:bg-blue-950/40 dark:text-blue-100'
          : 'bg-[#F4ECE0] text-[#5C4630] dark:bg-[#24201C] dark:text-[#E2CBB0]'
          }`}
      >
        <Clock className="w-4 h-4 shrink-0" />
        <span>{stayed ? 'Review after your stay.' : 'Review after your viewing.'}</span>
      </div>
    );
  }

  if (status.state === 'none' || status.state === 'signed_out') {
    return (
      <div className="flex items-center gap-2 rounded-xl px-3.5 py-2.5 text-xs font-semibold font-sans bg-[#F4ECE0] text-[#5C4630] dark:bg-[#24201C] dark:text-[#E2CBB0]">
        <Lock className="w-4 h-4 shrink-0" />
        <span>{stayed ? 'Only guests who stayed can review.' : 'Only people who viewed can review.'}</span>
      </div>
    );
  }

  return null;
};

interface WriteReviewModalProps {
  property: PropertyListing;
  existingReview?: PropertyReview;
  onClose: () => void;
  onSubmit: (
    revData: Omit<PropertyReview, 'id' | 'propertyId' | 'date'>,
    privateNote: string
  ) => void | Promise<void>;
  /** Reviews after a stay or viewing show their label and how long is left. */
  kind?: StayKind;
  stayDate?: string;
  daysLeft?: number;
  /** Show the "Note to host" box (only the host sees it). */
  allowNote?: boolean;
  initialNote?: string;
}

export const WriteReviewModal: React.FC<WriteReviewModalProps> = ({
  existingReview,
  onClose,
  onSubmit,
  kind,
  stayDate,
  daysLeft,
  allowNote = false,
  initialNote = ''
}) => {
  const { currentUser } = useApp();

  const [rating, setRating] = useState<number | undefined>(existingReview?.rating);
  const [comment, setComment] = useState(existingReview?.comment ?? '');
  const [note, setNote] = useState(initialNote);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [hoverRating, setHoverRating] = useState<number | null>(null);

  const getRatingLabel = (score: number) => {
    switch (score) {
      case 1:
        return '1 of 5 stars - Poor';
      case 2:
        return '2 of 5 stars - Fair';
      case 3:
        return '3 of 5 stars - Good';
      case 4:
        return '4 of 5 stars - Very Good';
      case 5:
        return '5 of 5 stars - Excellent';
      default:
        return `${score} of 5 stars`;
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const cleanComment = comment.trim();
    if (!rating) {
      setError('Choose 1 to 5 stars.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSubmit(
        {
          authorId: currentUser?.id || 'demo-seeker-001',
          authorName: currentUser?.name || 'Resident',
          authorAvatar: currentUser?.avatar,
          rating,
          comment: cleanComment ? cleanComment : undefined,
        },
        note.trim()
      );
    } catch (submitError) {
      setError(errorText(submitError));
    } finally {
      setSaving(false);
    }
  };

  const activeStarRating = hoverRating ?? rating ?? 0;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto flex items-start sm:items-center justify-center p-4 py-8 bg-black/60 backdrop-blur-2xs animate-in fade-in">
      <div className="bg-white dark:bg-[#111111] rounded-3xl max-w-lg w-full p-6 sm:p-7 shadow-2xl border border-neutral-200 dark:border-[#292929] animate-in zoom-in-95 duration-150 relative font-sans text-neutral-900 dark:text-[#F5F5F5]">
        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          className="absolute top-5 right-5 text-neutral-400 hover:text-neutral-900 dark:hover:text-white p-1 rounded-lg hover:bg-neutral-100 dark:hover:bg-[#1E1E1E] transition-colors cursor-pointer"
          aria-label="Close modal"
        >
          <X className="w-5 h-5" />
        </button>

        <h3 className="text-2xl font-editorial font-semibold mb-1">
          <span className="text-neutral-950 dark:text-[#F5F5F5]">{existingReview ? 'Edit your ' : 'Write a '}</span>
          <span className="text-[var(--rentike-bronze)]">review</span>
        </h3>
        <p className="text-xs text-neutral-500 dark:text-[#8A8A8A] mb-5">
          {kind
            ? `${kind === 'stayed' ? 'How was your stay?' : 'How was the viewing?'}${daysLeft ? ` · ${daysLeftText(daysLeft)}` : ''}`
            : 'Share your overall rating and feedback for this property.'}
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Your Name */}
          <div>
            <label className="block text-xs font-semibold text-neutral-700 dark:text-[#D5D5D5] mb-1">
              Your Name
            </label>
            <div className="flex items-center gap-3 p-3 rounded-2xl bg-neutral-50 dark:bg-[#151515] border border-neutral-200 dark:border-[#383838]">
              {currentUser?.avatar ? (
                <img
                  src={currentUser.avatar}
                  alt={currentUser.name || 'User'}
                  className="w-9 h-9 rounded-full object-cover"
                />
              ) : (
                <div className="w-9 h-9 rounded-full bg-[#F2E7D8] dark:bg-[#24201C] flex items-center justify-center text-[var(--rentike-bronze)] font-semibold">
                  {currentUser?.name?.charAt(0).toUpperCase() || 'U'}
                </div>
              )}

              <span className="text-sm font-semibold text-neutral-900 dark:text-[#F5F5F5]">
                {currentUser?.name || 'Resident'}
              </span>
            </div>
          </div>





          {/* Stars */}
          <div>
            <span className="block text-xs font-semibold text-neutral-700 dark:text-[#D5D5D5] mb-1">
              Your rating
            </span>
            <div className="flex items-center gap-1" onMouseLeave={() => setHoverRating(null)}>
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onMouseEnter={() => setHoverRating(star)}
                  onClick={() => {
                    setRating(star);
                    setError('');
                  }}
                  className="p-0.5 cursor-pointer"
                  aria-label={`Rate ${star} out of 5`}
                  aria-pressed={rating === star}
                >
                  <Star
                    className={`w-8 h-8 ${star <= activeStarRating
                      ? 'text-yellow-400 fill-yellow-400'
                      : 'text-neutral-300 dark:text-neutral-600'
                      }`}
                  />
                </button>
              ))}
            </div>
            <p className="mt-1 min-h-[16px] text-[11px] text-neutral-500 dark:text-[#8A8A8A]">
              {activeStarRating > 0 ? getRatingLabel(activeStarRating) : ''}
            </p>
          </div>

          {/* Written Review / Comment (Optional) */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-semibold text-neutral-700 dark:text-[#D5D5D5]">
                Your review
              </label>
              <span className="text-[11px] text-neutral-400 dark:text-[#7D7D7D] font-medium">Optional</span>
            </div>
            <textarea
              rows={4}
              value={comment}
              maxLength={2000}
              onChange={(e) => setComment(e.target.value)}
              placeholder="What was your experience like?"
              className="w-full px-3 py-2 bg-white dark:bg-[#151515] border border-neutral-300 dark:border-[#383838] text-neutral-900 dark:text-[#F5F5F5] rounded-xl text-xs focus:ring-2 focus:ring-black dark:focus:ring-white focus:outline-none"
            />

          </div>

          {/* Private note: only the host sees it */}
          {allowNote && (
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-neutral-700 dark:text-[#D5D5D5]">
                  Note to host
                </label>
                <span className="inline-flex items-center gap-1 text-[11px] text-neutral-400 dark:text-[#7D7D7D] font-medium">
                  <Lock className="w-3 h-3" />
                  Only they see it
                </span>
              </div>
              <textarea
                rows={2}
                value={note}
                maxLength={1000}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Anything they should fix?"
                className="w-full px-3 py-2 bg-white dark:bg-[#151515] border border-neutral-300 dark:border-[#383838] text-neutral-900 dark:text-[#F5F5F5] rounded-xl text-xs focus:ring-2 focus:ring-black dark:focus:ring-white focus:outline-none"
              />
            </div>
          )}

          {kind && (
            <div className="flex flex-wrap items-center gap-2">
              <StayBadge kind={kind} date={stayDate} />
              <span className="text-[11px] text-neutral-400 dark:text-[#7D7D7D]">Shows on your review</span>
            </div>
          )}

          <p aria-live="polite" className="min-h-[16px] text-xs font-semibold text-red-600 dark:text-red-400">
            {error}
          </p>

          {/* Actions */}
          <div className="flex items-center justify-end gap-3 pt-3 border-t border-neutral-100 dark:border-[#262626]">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 text-xs font-semibold text-neutral-700 dark:text-neutral-300 bg-[#FBF8F2] dark:bg-[#1B1B1B] border border-[#E7DED2] dark:border-neutral-700 rounded-xl hover:bg-[#F3ECE2] dark:hover:bg-[#242424] transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 text-xs font-bold bg-[var(--rentike-bronze)] text-white rounded-xl hover:bg-neutral-800 dark:hover:bg-neutral-200 transition-colors shadow-2xs cursor-pointer active:scale-98 disabled:opacity-60"
            >
              {saving ? 'Saving…' : existingReview ? 'Save changes' : 'Post review'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};