using System.Text.Json;
using Microsoft.AspNetCore.Mvc;
using StateServices.Models;

namespace StateServices.Controllers;

public sealed class ApplicationController : Controller
{
    private const string DraftKey = "ApplicationDraft";
    private ApplicationDraft Load() =>
        JsonSerializer.Deserialize<ApplicationDraft>(HttpContext.Session.GetString(DraftKey) ?? "{}")!;
    private void Save(ApplicationDraft draft) => HttpContext.Session.SetString(DraftKey, JsonSerializer.Serialize(draft));

    private IActionResult? Guard(ApplicationDraft draft)
    {
        if (draft.ConfirmationNumber is not null) return RedirectToAction(nameof(Confirmation));
        if (!draft.ApplicantComplete) return RedirectToAction(nameof(Applicant));
        return null;
    }

    [HttpGet]
    public IActionResult Index() => View(Load());

    [HttpPost]
    public IActionResult Start()
    {
        Save(new ApplicationDraft());
        return RedirectToAction(nameof(Applicant));
    }

    [HttpGet]
    public IActionResult Applicant()
    {
        var draft = Load();
        if (draft.ConfirmationNumber is not null) return RedirectToAction(nameof(Confirmation));
        return View(draft.Applicant);
    }

    [HttpPost]
    public IActionResult Applicant(Applicant applicant)
    {
        var draft = Load();
        if (draft.ConfirmationNumber is not null) return RedirectToAction(nameof(Confirmation));
        if (!ModelState.IsValid) return View(applicant);
        draft.Applicant = applicant;
        draft.ApplicantComplete = true;
        Save(draft);
        return RedirectToAction(nameof(Household));
    }

    [HttpGet]
    public IActionResult Household(string search = "", string sort = "name", int page = 1)
    {
        var draft = Load();
        if (Guard(draft) is { } redirect) return redirect;
        IEnumerable<HouseholdMember> members = draft.Members;
        if (!string.IsNullOrWhiteSpace(search))
            members = members.Where(member => member.Name.Contains(search.Trim(), StringComparison.OrdinalIgnoreCase));
        members = sort switch
        {
            "name-desc" => members.OrderByDescending(member => member.Name).ThenBy(member => member.Id),
            "income" => members.OrderBy(member => member.MonthlyIncome).ThenBy(member => member.Id),
            _ => members.OrderBy(member => member.Name).ThenBy(member => member.Id)
        };
        var matching = members.Count();
        var pages = Math.Max(1, (matching + 1) / 2);
        page = Math.Clamp(page, 1, pages);
        return View(new HouseholdPage
        {
            Members = members.Skip((page - 1) * 2).Take(2).ToList(),
            Search = search, Sort = sort, Page = page, Pages = pages,
            Total = draft.Members.Count, Matching = matching
        });
    }

    [HttpGet]
    public IActionResult Add()
    {
        if (Guard(Load()) is { } redirect) return redirect;
        return View("Member", new HouseholdMember());
    }

    [HttpPost]
    public IActionResult Add(HouseholdMember member)
    {
        var draft = Load();
        if (Guard(draft) is { } redirect) return redirect;
        if (!ModelState.IsValid) return View("Member", member);
        member.Id = draft.NextMemberId++;
        draft.Members.Add(member);
        Save(draft);
        TempData["Notice"] = "Household member added.";
        return RedirectToAction(nameof(Household));
    }

    [HttpGet]
    public IActionResult Edit(int id)
    {
        var draft = Load();
        if (Guard(draft) is { } redirect) return redirect;
        var member = draft.Members.Find(member => member.Id == id);
        return member is null ? NotFound() : View("Member", member);
    }

    [HttpPost]
    public IActionResult Edit(int id, HouseholdMember member)
    {
        var draft = Load();
        if (Guard(draft) is { } redirect) return redirect;
        var index = draft.Members.FindIndex(existing => existing.Id == id);
        if (index < 0) return NotFound();
        member.Id = id;
        if (!ModelState.IsValid) return View("Member", member);
        draft.Members[index] = member;
        Save(draft);
        TempData["Notice"] = "Household member updated.";
        return RedirectToAction(nameof(Household));
    }

    [HttpGet]
    public IActionResult Delete(int id)
    {
        var draft = Load();
        if (Guard(draft) is { } redirect) return redirect;
        var member = draft.Members.Find(member => member.Id == id);
        return member is null ? NotFound() : View(member);
    }

    [HttpPost, ActionName("Delete")]
    public IActionResult DeleteConfirmed(int id)
    {
        var draft = Load();
        if (Guard(draft) is { } redirect) return redirect;
        var member = draft.Members.Find(member => member.Id == id);
        if (member is null) return NotFound();
        draft.Members.Remove(member);
        Save(draft);
        TempData["Notice"] = "Household member deleted.";
        return RedirectToAction(nameof(Household));
    }

    [HttpPost]
    public IActionResult Next()
    {
        var draft = Load();
        if (Guard(draft) is { } redirect) return redirect;
        if (draft.Members.Count == 0)
        {
            TempData["Warning"] = "Add at least one household member before continuing.";
            return RedirectToAction(nameof(Household));
        }
        return RedirectToAction(nameof(Review));
    }

    [HttpGet]
    public IActionResult Review()
    {
        var draft = Load();
        if (Guard(draft) is { } redirect) return redirect;
        if (draft.Members.Count == 0) return RedirectToAction(nameof(Household));
        return View(new ReviewPage { Draft = draft });
    }

    [HttpPost]
    public IActionResult Submit(ReviewPage review)
    {
        var draft = Load();
        if (Guard(draft) is { } redirect) return redirect;
        if (draft.Members.Count == 0) return RedirectToAction(nameof(Household));
        // The persisted draft, never posted review data, is the source of truth.
        review.Draft = draft;
        if (!ModelState.IsValid) return View("Review", review);
        draft.ConfirmationNumber = $"DEMO-{Guid.NewGuid():N}";
        Save(draft);
        return RedirectToAction(nameof(Confirmation));
    }

    [HttpGet]
    public IActionResult Confirmation()
    {
        var draft = Load();
        return draft.ConfirmationNumber is null ? RedirectToAction(nameof(Index)) : View(draft);
    }

    [HttpGet]
    public IActionResult Error()
    {
        Response.StatusCode = 500;
        return View();
    }
}
