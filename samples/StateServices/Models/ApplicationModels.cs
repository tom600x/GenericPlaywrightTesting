using System.ComponentModel.DataAnnotations;

namespace StateServices.Models;

public sealed class Applicant
{
    [Required, StringLength(80), Display(Name = "First name")]
    public string FirstName { get; set; } = "";
    [Required, StringLength(80), Display(Name = "Last name")]
    public string LastName { get; set; } = "";
    [Required, EmailAddress, StringLength(160), Display(Name = "Email address")]
    public string Email { get; set; } = "";
    [Required, StringLength(160), Display(Name = "Street address")]
    public string Address { get; set; } = "";
    [Required, RegularExpression("^(Adams|Dauphin|Lancaster|York)$", ErrorMessage = "Select a listed county.")]
    public string County { get; set; } = "";
    [Required, RegularExpression("^(Email|Telephone)$", ErrorMessage = "Select a contact preference."),
     Display(Name = "Contact preference")]
    public string ContactPreference { get; set; } = "";
    [Display(Name = "Send application updates")]
    public bool Updates { get; set; }
    [StringLength(1000), Display(Name = "Additional information")]
    public string? Notes { get; set; }
}

public sealed class HouseholdMember
{
    public int Id { get; set; }
    [Required, StringLength(100), Display(Name = "Member name")]
    public string Name { get; set; } = "";
    [Required, RegularExpression("^(Spouse|Child|Parent|Other)$", ErrorMessage = "Select a listed relationship.")]
    public string Relationship { get; set; } = "";
    [Required, Range(0, 120), Display(Name = "Age")]
    public int? Age { get; set; }
    [Required, Range(typeof(decimal), "0", "1000000"), Display(Name = "Monthly income")]
    public decimal? MonthlyIncome { get; set; }
}

public sealed class ApplicationDraft
{
    public Applicant Applicant { get; set; } = new();
    public bool ApplicantComplete { get; set; }
    public List<HouseholdMember> Members { get; set; } = [];
    public int NextMemberId { get; set; } = 1;
    public string? ConfirmationNumber { get; set; }
}

public sealed class HouseholdPage
{
    public List<HouseholdMember> Members { get; set; } = [];
    public string Search { get; set; } = "";
    public string Sort { get; set; } = "name";
    public int Page { get; set; }
    public int Pages { get; set; }
    public int Total { get; set; }
    public int Matching { get; set; }
}

public sealed class ReviewPage
{
    [Microsoft.AspNetCore.Mvc.ModelBinding.BindNever]
    [Microsoft.AspNetCore.Mvc.ModelBinding.Validation.ValidateNever]
    public ApplicationDraft Draft { get; set; } = new();
    [Range(typeof(bool), "true", "true", ErrorMessage = "You must certify the application before submitting.")]
    [Display(Name = "I certify that this demonstration application is accurate")]
    public bool Certified { get; set; }
}
